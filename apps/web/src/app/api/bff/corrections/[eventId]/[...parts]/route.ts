import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import {
  correctionProposalSchema,
  correctionDecisionSchema,
  idempotencyKeySchema,
} from "@wgms/validation";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { historyPage, correctionReceipt } from "@/lib/gifts/history";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Gift history or correction unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function handle(
  req: Request,
  { params }: { params: Promise<{ eventId: string; parts: string[] }> },
) {
  const { eventId, parts } = await params;
  const [giftId, correctionId, action] = parts;
  const write = req.method === "POST";
  const decision =
    write &&
    parts.length === 3 &&
    action === "decision" &&
    z.uuid().safeParse(correctionId).success;
  if (
    !z.uuid().safeParse(eventId).success ||
    !z.uuid().safeParse(giftId).success ||
    (!decision && parts.length !== 1)
  )
    return reply(404);
  const query = new URL(req.url).searchParams;
  const cursor = query.get("cursor");
  if (query.size && (write || query.size !== 1 || !z.uuid().safeParse(cursor).success))
    return reply(400);
  const base = "/api/v1/events/" + eventId + "/gifts/" + giftId;
  try {
    if (write) assertSameOriginMutation(req, parseWebServerEnv());
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== session.cachePartition)
      return reply(write ? 403 : 409);
    const client = accountGateway(session.accessToken);
    const opts = { correlationId: randomUUID(), signal: req.signal };
    if (!write) {
      const result = historyPage.parse(
        await client.request(base + "/history" + (cursor ? "?cursor=" + cursor : ""), opts),
      );
      const { data } = result;
      if (
        data.eventId !== eventId ||
        data.giftId !== giftId ||
        data.revisions.some((r) => r.correction && r.correction.giftId !== giftId)
      )
        return reply(404);
      return reply(200, result);
    }
    const key = idempotencyKeySchema.safeParse(req.headers.get("idempotency-key"));
    if (!key.success) return reply(400);
    const parsed = (decision ? correctionDecisionSchema : correctionProposalSchema).safeParse(
      await req.json().catch(() => null),
    );
    if (!parsed.success) return reply(422);
    const body = parsed.data;
    const result = await client.request<{ data: unknown }>(
      base + "/corrections" + (decision ? "/" + correctionId + "/decision" : ""),
      { ...opts, method: "POST", body: JSON.stringify(body), idempotencyKey: key.data },
    );
    const data = correctionReceipt.parse(result.data);
    const status =
      "decision" in body ? (body.decision === "APPROVE" ? "APPROVED" : "REJECTED") : "PENDING";
    if (
      data.eventId !== eventId ||
      data.giftId !== giftId ||
      data.version !== body.expectedVersion + 1 ||
      data.status !== status ||
      (decision && data.correctionId !== correctionId)
    )
      return reply(503);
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
