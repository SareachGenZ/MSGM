import { queryOptions } from "@tanstack/react-query";
import { eventKey, ReadError, type EventScope } from "@/lib/events/queries";
import { matchesReceipt, type Attempt } from "./model";
function url(scope: EventScope, path: string) {
  if (!scope.eventId) throw new ReadError(404);
  return "/api/bff/gifts/" + scope.eventId + "/" + path;
}
export function giftQuery<T>(scope: EventScope, path: string) {
  return queryOptions({
    queryKey: eventKey(scope, "gifts", { path }),
    queryFn: async ({ signal }): Promise<T> => {
      const res = await fetch(url(scope, path), {
        signal,
        cache: "no-store",
        redirect: "error",
        headers: { "x-wgms-partition": scope.partition },
      });
      if (!res.ok) throw new ReadError(res.status);
      const result = await res.json();
      signal.throwIfAborted();
      return result;
    },
  });
}

export async function sendGift(scope: EventScope, attempt: Attempt) {
  try {
    const res = await fetch(url(scope, "list"), {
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
    });
    if ([400, 401, 403, 404, 409, 422, 429].includes(res.status))
      return { state: "denied" as const, status: res.status };
    if (res.status === 201 && scope.eventId) {
      const { data } = await res.json();
      if (matchesReceipt(data, scope.eventId, attempt.body))
        return { state: "saved" as const, data };
    }
  } catch {
    /* A lost response can follow a successful commit. */
  }
  return { state: "unknown" as const };
}
