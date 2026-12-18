import { queryOptions } from "@tanstack/react-query";
import type { GiftDecisionReceipt } from "@wgms/contracts";
import { eventKey, ReadError, type EventScope } from "@/lib/events/queries";
import { matchesDecisionReceipt, type DecisionAttempt, type ReviewQueuePage } from "./model";

function baseUrl(scope: EventScope) {
  if (!scope.eventId) throw new ReadError(404);
  return "/api/bff/verification/" + scope.eventId;
}

export function reviewQueueQuery(
  scope: EventScope,
  params: { q: string; cursor: string },
  enabled = true,
) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.cursor) search.set("cursor", params.cursor);
  const qs = search.toString();
  return queryOptions({
    queryKey: eventKey(scope, "verification", { q: params.q, cursor: params.cursor }),
    enabled: enabled && !!scope.eventId,
    queryFn: async ({ signal }): Promise<ReviewQueuePage> => {
      const res = await fetch(baseUrl(scope) + "/queue" + (qs ? "?" + qs : ""), {
        signal,
        cache: "no-store",
        redirect: "error",
        headers: { "x-wgms-partition": scope.partition },
      });
      if (!res.ok) throw new ReadError(res.status);
      const result: ReviewQueuePage = await res.json();
      signal.throwIfAborted();
      return result;
    },
  });
}

export type DecisionOutcome =
  | { state: "decided"; data: GiftDecisionReceipt }
  | { state: "denied"; status: number }
  | { state: "unknown" };

export async function submitGiftDecision(
  scope: EventScope,
  attempt: DecisionAttempt,
): Promise<DecisionOutcome> {
  if (!scope.eventId) return { state: "denied", status: 404 };
  try {
    const res = await fetch(
      baseUrl(scope) + "/gifts/" + encodeURIComponent(attempt.giftId) + "/decisions",
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        headers: {
          "content-type": "application/json",
          "idempotency-key": attempt.key,
          "x-wgms-partition": scope.partition,
        },
        body: JSON.stringify(attempt.body),
      },
    );
    if ([400, 401, 403, 404, 409, 422, 429].includes(res.status)) {
      return { state: "denied", status: res.status };
    }
    if (res.status === 200) {
      const payload = (await res.json()) as { data?: unknown };
      if (matchesDecisionReceipt(payload?.data, scope.eventId, attempt.giftId, attempt.body)) {
        return { state: "decided", data: payload.data };
      }
    }
  } catch {
    /* A lost response or timeout may follow an already-committed decision. */
  }
  return { state: "unknown" };
}
