import { QueryClient, QueryCache, queryOptions } from "@tanstack/react-query";
import type { Wedding, Access, Summary } from "./model";

export type EventScope = { partition: string; eventId: string | null };
export type Choice = Pick<Summary, "id" | "title">;
export type Details = { data: Wedding; meta: Access };

export class ReadError extends Error {
  constructor(readonly status: number) {
    super("Wedding data unavailable");
  }
}

export function makeEventClient(onSessionChanged: () => void) {
  return new QueryClient({
    queryCache: new QueryCache({
      onError(error) {
        if (error instanceof ReadError && [401, 409].includes(error.status)) onSessionChanged();
      },
    }),
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 0,
        gcTime: 60_000,
        refetchOnWindowFocus: "always",
        refetchOnReconnect: "always",
      },
    },
  });
}

export function clearEventQueries(client: QueryClient) {
  // Cancellation discards late results even if the transport ignores its signal.
  void client.cancelQueries();
  client.clear();
}

export function eventKey(
  scope: EventScope,
  resource: string,
  filters: Readonly<Record<string, string>> = {},
) {
  return ["weddings", scope.partition, scope.eventId, resource, filters] as const;
}

export async function read<T>(partition: string, path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/bff/events/" + path, {
    signal,
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
    headers: { "x-wgms-partition": partition },
  });
  if (!response.ok) throw new ReadError(response.status);
  const data: T = await response.json();
  signal.throwIfAborted();
  return data;
}
export function choicesQuery(scope: EventScope) {
  return queryOptions({
    queryKey: eventKey(scope, "options"),
    queryFn: ({ signal }) => read<Choice[]>(scope.partition, "options", signal),
  });
}
export function detailsQuery(scope: EventScope) {
  return queryOptions({
    queryKey: eventKey(scope, "details"),
    enabled: !!scope.eventId,
    queryFn: async ({ signal }) => {
      if (!scope.eventId) throw new ReadError(404);
      const result = await read<Details>(
        scope.partition,
        encodeURIComponent(scope.eventId),
        signal,
      );
      if (result.data.id !== scope.eventId) throw new ReadError(404);
      return result;
    },
  });
}
