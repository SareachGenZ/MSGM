import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { createGiftRequestSchema } from "@wgms/validation";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { matchesReceipt, type GiftPage } from "@/lib/gifts/model";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Gift request unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
type Context = { params: Promise<{ eventId: string; resource: string }> };
async function handle(req: Request, { params }: Context) {
  const { eventId, resource } = await params;
  const { searchParams } = new URL(req.url);
  const write = req.method === "POST";
  if (
    !z.uuid().safeParse(eventId).success ||
    (write
      ? resource !== "list"
      : resource !== "list" && resource !== "options" && !z.uuid().safeParse(resource).success)
  )
    return reply(404);
  if (
    [...searchParams.keys()].some(
      (key) =>
        write ||
        resource !== "list" ||
        !["q", "cursor"].includes(key) ||
        searchParams.getAll(key).length !== 1,
    )
  )
    return reply(400);
  try {
    if (write) assertSameOriginMutation(req, parseWebServerEnv());
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== session.cachePartition)
      return reply(write ? 403 : 409);
    const client = accountGateway(session.accessToken);
    const path = "/api/v1/events/" + eventId + "/gifts";
    const opts = { correlationId: randomUUID(), signal: req.signal };
    if (write) {
      const key = z.uuid().safeParse(req.headers.get("idempotency-key"));
      if (!key.success) return reply(400);
      const body = createGiftRequestSchema.safeParse(await req.json().catch(() => null));
      if (!body.success) return reply(422);
      const { data } = await client.submitGift(eventId, body.data, key.data, opts);
      if (!matchesReceipt(data, eventId, body.data)) return reply(503);
      return reply(201, { data });
    }
    if (resource === "list") {
      const result = await client.request<GiftPage>(path + "?" + searchParams.toString(), opts);
      if (result.data.some((row) => row.eventId !== eventId)) return reply(404);
      return reply(200, { data: result.data, meta: result.meta });
    }
    const { data } = await client.request<{ data: { eventId: string; id?: string } }>(
      path + "/" + resource,
      opts,
    );
    if (data.eventId !== eventId || (resource !== "options" && data.id !== resource))
      return reply(404);
    return reply(200, { data });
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
