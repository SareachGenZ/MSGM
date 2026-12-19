import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { routeFor, accessFor } from "@/lib/communications/model";

function reply(status: number, value?: unknown) {
  return Response.json(value ?? { error: "Request unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function handle(req: Request, { params }: { params: Promise<{ parts: string[] }> }) {
  const route = routeFor(req.method, (await params).parts);
  if (!route) return reply(404);
  const q = new URL(req.url).searchParams;
  if (
    q.size &&
    (!route.query ||
      [...q.keys()].some((k) => q.getAll(k).length !== 1) ||
      !route.query.safeParse(Object.fromEntries(q)).success)
  )
    return reply(400);
  try {
    if (route.input) assertSameOriginMutation(req, parseWebServerEnv());
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== session.cachePartition)
      return reply(route.input ? 403 : 409);
    let body: string | undefined, idempotencyKey: string | undefined;
    if (route.input) {
      idempotencyKey = z.uuid().safeParse(req.headers.get("idempotency-key")).data;
      if (!idempotencyKey) return reply(400);
      const parsed = route.input.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return reply(422);
      body = JSON.stringify(parsed.data);
    }
    const result = await accountGateway(session.accessToken).request<{
      data: unknown;
      meta?: unknown;
    }>("/api/v1/" + route.path + (q.size ? "?" + q : ""), {
      method: req.method,
      correlationId: randomUUID(),
      idempotencyKey,
      signal: req.signal,
      body,
    });
    const data = route.output.parse(result.data);
    return reply(route.created ? 201 : 200, {
      data: route.access ? accessFor(data) : data,
      meta: route.meta?.parse(result.meta),
    });
  } catch (e) {
    if (e instanceof CsrfOriginError) return reply(403);
    return reply(
      e instanceof WgmsApiError && [400, 401, 403, 404, 409, 422, 429].includes(e.status)
        ? e.status
        : 503,
    );
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
