import { queryOptions } from "@tanstack/react-query";
import { eventKey, ReadError, type EventScope } from "@/lib/events/queries";

export async function request(
  scope: EventScope,
  path: string,
  signal: AbortSignal,
  post?: { key?: string; body?: unknown },
) {
  const res = await fetch("/api/bff/reports/" + scope.eventId + "/" + path, {
    method: post ? "POST" : "GET",
    signal,
    cache: "no-store",
    redirect: "error",
    headers: {
      "x-wgms-partition": scope.partition,
      ...(post?.key ? { "content-type": "application/json", "idempotency-key": post.key } : {}),
    },
    body: JSON.stringify(post?.body),
  });
  if (!res.ok) throw new ReadError(res.status);
  return res;
}
export function reportQuery<T>(scope: EventScope, path: string, enabled = true) {
  return queryOptions({
    queryKey: eventKey(scope, "reports", { path }),
    enabled: !!scope.eventId && enabled,
    queryFn: async ({ signal }): Promise<T> => {
      const res = await request(scope, path, signal);
      const { data } = await res.json();
      signal.throwIfAborted();
      return data;
    },
  });
}
export function reportAccess(scope: EventScope) {
  return reportQuery<{ read: boolean; export: boolean }>(scope, "access");
}
