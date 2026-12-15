import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { assignment, collectionRoute, page, session, staff, summary } from "@/lib/collection/model";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Collection unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function handle(
  req: Request,
  { params }: { params: Promise<{ eventId: string; parts: string[] }> },
) {
  const { eventId, parts } = await params;
  const route = collectionRoute(req.method, parts);
  if (!route || !z.uuid().safeParse(eventId).success) return reply(404);
  const list = route.kind === "list" || route.kind === "assignments";
  const query = new URL(req.url).searchParams;
  if (
    [...query.keys()].some(
      (k) =>
        !list ||
        k !== "after" ||
        query.getAll(k).length !== 1 ||
        !z.uuid().safeParse(query.get(k)).success,
    )
  )
    return reply(400);
  const write = route.kind === "write";
  try {
    if (write) assertSameOriginMutation(req, parseWebServerEnv());
    const auth = await getVerifiedBffSession();
    if (auth.status !== "authenticated") return reply(auth.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== auth.cachePartition)
      return reply(write ? 403 : 409);
    const client = accountGateway(auth.accessToken);
    const base = "/api/v1/events/" + eventId;
    const path =
      route.kind === "staff"
        ? base + "/assignments/collectors"
        : base + "/collection-sessions" + (parts[0] === "list" ? "" : "/" + parts.join("/"));
    const opts = { correlationId: randomUUID(), signal: req.signal };
    if (route.kind === "write") {
      const parsed = route.body.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return reply(422);
      const { data } = await client.request<{ data: unknown }>(path, {
        ...opts,
        method: req.method,
        body: JSON.stringify(parsed.data),
      });
      const result = z.object({ session, assignment: assignment.nullable() }).parse(data);
      if (
        result.session.eventId !== eventId ||
        (parts[0] !== "list" && result.session.id !== parts[0]) ||
        (result.assignment &&
          (result.assignment.eventId !== eventId || result.assignment.sessionId !== parts[0]))
      )
        return reply(503);
      return reply(200, { data: result.session });
    }
    if (list) query.set("limit", route.kind === "list" ? "25" : "100");
    const { data, meta } = await client.request<{ data: unknown; meta?: unknown }>(
      path + (list ? "?" + query : ""),
      opts,
    );
    if (route.kind === "list") {
      const rows = session.array().parse(data);
      if (rows.some((s) => s.eventId !== eventId)) return reply(404);
      return reply(200, { data: rows, meta: page.parse(meta) });
    }
    if (route.kind === "assignments") {
      const rows = assignment.array().parse(data);
      if (
        rows.some((a) => a.eventId !== eventId || a.sessionId !== parts[0] || a.status !== "ACTIVE")
      )
        return reply(404);
      return reply(200, { data: rows, meta: page.parse(meta) });
    }
    const item =
      route.kind === "staff"
        ? staff.parse(data)
        : route.kind === "summary"
          ? summary.parse(data)
          : session.parse(data);
    if (
      item.eventId !== eventId ||
      ("sessionId" in item && item.sessionId !== parts[0]) ||
      ("id" in item && item.id !== parts[0])
    )
      return reply(404);
    return reply(200, { data: item });
  } catch (error) {
    if (error instanceof CsrfOriginError) return reply(403);
    return reply(
      error instanceof WgmsApiError && [400, 401, 403, 404, 409, 422, 429].includes(error.status)
        ? error.status
        : 503,
    );
  }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
