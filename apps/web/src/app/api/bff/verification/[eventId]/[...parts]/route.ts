import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { giftDecisionRequestSchema, idempotencyKeySchema } from "@wgms/validation";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import {
  matchesDecisionReceipt,
  reviewQueueItem,
  reviewQueueMeta,
  verificationRoute,
} from "@/lib/verification/model";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Verification unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function handle(
  req: Request,
  { params }: { params: Promise<{ eventId: string; parts: string[] }> },
) {
  const { eventId, parts } = await params;
  if (!z.uuid().safeParse(eventId).success) return reply(404);
  const normalizedEventId = eventId.toLowerCase();
  const route = verificationRoute(req.method, parts);
  if (!route) return reply(404);

  const { searchParams } = new URL(req.url);
  if (route.kind === "decide") {
    if ([...searchParams.keys()].length > 0) return reply(400);
  } else {
    for (const key of searchParams.keys()) {
      if (!["q", "cursor"].includes(key) || searchParams.getAll(key).length !== 1) {
        return reply(400);
      }
    }
    const q = searchParams.get("q");
    if (q !== null && q.length > 80) return reply(400);
    const cursor = searchParams.get("cursor");
    if (cursor !== null && !z.uuid().safeParse(cursor).success) return reply(400);
  }

  const write = route.kind === "decide";
  try {
    if (write) assertSameOriginMutation(req, parseWebServerEnv());
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated") {
      return reply(session.status === "unavailable" ? 503 : 401);
    }
    if (req.headers.get("x-wgms-partition") !== session.cachePartition) {
      return reply(write ? 403 : 409);
    }

    const client = accountGateway(session.accessToken);
    const opts = { correlationId: randomUUID(), signal: req.signal };

    if (route.kind === "decide") {
      const key = idempotencyKeySchema.safeParse(req.headers.get("idempotency-key"));
      if (!key.success) return reply(400);
      const parsedBody = giftDecisionRequestSchema.safeParse(await req.json().catch(() => null));
      if (!parsedBody.success) return reply(422);
      const { data } = await client.decideGift(
        normalizedEventId,
        route.giftId,
        parsedBody.data,
        key.data,
        opts,
      );
      if (!matchesDecisionReceipt(data, normalizedEventId, route.giftId, parsedBody.data)) {
        return reply(503);
      }
      return reply(200, { data });
    }

    const upstreamParams = new URLSearchParams();
    const q = searchParams.get("q")?.trim();
    const cursor = searchParams.get("cursor");
    if (q) upstreamParams.set("q", q);
    if (cursor) upstreamParams.set("cursor", cursor);
    const qs = upstreamParams.toString();
    const result = await client.request<{ data: unknown; meta: unknown }>(
      "/api/v1/events/" + normalizedEventId + "/review-queue" + (qs ? "?" + qs : ""),
      opts,
    );
    const parsedRows = reviewQueueItem.array().safeParse(result.data);
    const parsedMeta = reviewQueueMeta.safeParse(result.meta);
    if (!parsedRows.success || !parsedMeta.success) return reply(503);
    if (parsedRows.data.some((row) => row.eventId.toLowerCase() !== normalizedEventId)) {
      return reply(404);
    }
    return reply(200, { data: parsedRows.data, meta: parsedMeta.data });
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
