import { queryOptions } from "@tanstack/react-query";
import { eventKey, ReadError, type EventScope } from "@/lib/events/queries";
import type { Page, Session } from "./model";

async function request<T>(
  scope: EventScope,
  path: string,
  signal: AbortSignal,
  method = "GET",
  body?: unknown,
): Promise<T> {
  if (!scope.eventId) throw new ReadError(404);
  const res = await fetch("/api/bff/collection/" + scope.eventId + "/" + path, {
    method,
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { "x-wgms-partition": scope.partition, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ReadError(res.status);
  const result = await res.json();
  signal.throwIfAborted();
  return result;
}
export function collectionQuery<T>(scope: EventScope, path: string, enabled = true) {
  return queryOptions({
    queryKey: eventKey(scope, "collection", { path }),
    enabled,
    queryFn: ({ signal }) => request<{ data: T }>(scope, path, signal),
  });
}
export function collectionPages<T>(scope: EventScope, path: string, enabled = true) {
  return queryOptions({
    queryKey: eventKey(scope, "collection", { path }),
    enabled,
    queryFn: async ({ signal }) => {
      const page = await request<Page<T>>(scope, path, signal);
      const seen = new Set<string>();
      while (page.meta.nextCursor) {
        const cursor = page.meta.nextCursor;
        if (seen.has(cursor)) throw new ReadError(503);
        seen.add(cursor);
        const next = await request<Page<T>>(scope, path + "?after=" + cursor, signal);
        page.data.push(...next.data);
        page.meta = next.meta;
      }
      return page;
    },
  });
}
export function saveSession(scope: EventScope, path: string, body: unknown, method = "POST") {
  return request<{ data: Session }>(scope, path, AbortSignal.timeout(15000), method, body);
}
