import { queryOptions } from "@tanstack/react-query";
import { eventKey, ReadError, type EventScope } from "@/lib/events/queries";
import {
  buildGuestFilterQueryString,
  type DuplicateGuestHint,
  type GuestCategoryItem,
  type GuestContextAccess,
  type GuestFilterState,
  type GuestGroupItem,
  type GuestGroupMemberItem,
  type GuestImportJobItem,
  type GuestImportRowErrorItem,
  type GuestItem,
} from "./model";

async function readGuestBff<T>(
  scope: EventScope,
  resourcePath: string,
  signal: AbortSignal,
): Promise<T> {
  if (!scope.eventId) throw new ReadError(404);
  const response = await fetch(
    `/api/bff/guests/${encodeURIComponent(scope.eventId)}/${resourcePath}`,
    {
      signal,
      cache: "no-store",
      redirect: "error",
      credentials: "same-origin",
      headers: { "x-wgms-partition": scope.partition },
    },
  );
  if (!response.ok) throw new ReadError(response.status);
  const data: T = await response.json();
  signal.throwIfAborted();
  return data;
}

export function guestAccessQuery(scope: EventScope) {
  return queryOptions({
    queryKey: eventKey(scope, "guest-access"),
    enabled: !!scope.eventId,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{ data: GuestContextAccess }>(scope, "permissions", signal);
      if (result.data.eventId !== scope.eventId) throw new ReadError(404);
      return result.data;
    },
  });
}

export function guestListQuery(scope: EventScope, filters: GuestFilterState) {
  const qs = buildGuestFilterQueryString(filters);
  return queryOptions({
    queryKey: eventKey(scope, "guests", { qs }),
    enabled: !!scope.eventId,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{
        data: GuestItem[];
        meta: { nextCursor: string | null };
      }>(scope, `list?${qs}`, signal);
      if (result.data.some((g) => g.eventId !== scope.eventId)) throw new ReadError(404);
      return result;
    },
  });
}

export function guestDetailQuery(scope: EventScope, guestId: string) {
  return queryOptions({
    queryKey: eventKey(scope, "guest-detail", { guestId }),
    enabled: !!scope.eventId && !!guestId,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{ data: GuestItem }>(
        scope,
        `detail?guestId=${encodeURIComponent(guestId)}`,
        signal,
      );
      if (result.data.eventId !== scope.eventId || result.data.id !== guestId.toLowerCase()) {
        throw new ReadError(404);
      }
      return result.data;
    },
  });
}

export function guestDuplicatesQuery(
  scope: EventScope,
  params: {
    readonly name: string;
    readonly phone: string;
    readonly email: string;
    readonly excludeGuestId?: string;
  },
) {
  const search = new URLSearchParams();
  if (params.name.trim()) search.set("name", params.name.trim());
  if (params.phone.trim()) search.set("phone", params.phone.trim());
  if (params.email.trim()) search.set("email", params.email.trim());
  if (params.excludeGuestId) search.set("excludeGuestId", params.excludeGuestId);
  const qs = search.toString();

  return queryOptions({
    queryKey: eventKey(scope, "guest-duplicates", { qs }),
    enabled: !!scope.eventId && qs.length > 0,
    queryFn: ({ signal }) =>
      readGuestBff<{ data: DuplicateGuestHint[]; meta: { hasDuplicates: boolean } }>(
        scope,
        `duplicates?${qs}`,
        signal,
      ),
  });
}

export function guestCategoriesQuery(scope: EventScope, includeArchived = false, enabled = true) {
  const qs = `includeArchived=${includeArchived ? "true" : "false"}`;
  return queryOptions({
    queryKey: eventKey(scope, "guest-categories", { qs }),
    enabled: !!scope.eventId && enabled,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{ data: GuestCategoryItem[] }>(
        scope,
        `categories?${qs}`,
        signal,
      );
      if (result.data.some((c) => c.eventId !== scope.eventId)) throw new ReadError(404);
      return result.data;
    },
  });
}

export function guestGroupsQuery(
  scope: EventScope,
  params: { readonly q?: string; readonly cursor?: string } = {},
  enabled = true,
) {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.cursor) search.set("cursor", params.cursor);
  const qs = search.toString();
  return queryOptions({
    queryKey: eventKey(scope, "guest-groups", { qs }),
    enabled: !!scope.eventId && enabled,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{
        data: GuestGroupItem[];
        meta: { nextCursor: string | null };
      }>(scope, `groups${qs ? `?${qs}` : ""}`, signal);
      if (result.data.some((g) => g.eventId !== scope.eventId)) throw new ReadError(404);
      return result;
    },
  });
}

export function guestGroupMembersQuery(scope: EventScope, groupId: string | null, enabled = true) {
  return queryOptions({
    queryKey: eventKey(scope, "guest-group-members", { groupId: groupId ?? "" }),
    enabled: !!scope.eventId && !!groupId && enabled,
    queryFn: async ({ signal }) => {
      if (!groupId) throw new ReadError(400);
      const result = await readGuestBff<{ data: GuestGroupMemberItem[] }>(
        scope,
        `group-members?groupId=${encodeURIComponent(groupId)}`,
        signal,
      );
      if (result.data.some((m) => m.eventId !== scope.eventId)) throw new ReadError(404);
      return result.data;
    },
  });
}

export function guestImportsQuery(scope: EventScope, enabled = true) {
  return queryOptions({
    queryKey: eventKey(scope, "guest-imports"),
    enabled: !!scope.eventId && enabled,
    queryFn: async ({ signal }) => {
      const result = await readGuestBff<{
        data: GuestImportJobItem[];
        meta: { nextCursor: string | null; hasMore: boolean };
      }>(scope, "imports?limit=15", signal);
      if (result.data.some((j) => j.eventId !== scope.eventId)) throw new ReadError(404);
      return result.data;
    },
  });
}

export function guestImportErrorsQuery(
  scope: EventScope,
  jobId: string | null,
  cursor?: string,
  enabled = true,
) {
  const search = new URLSearchParams();
  if (jobId) search.set("jobId", jobId);
  search.set("limit", "50");
  if (cursor) search.set("cursor", cursor);
  const qs = search.toString();

  return queryOptions({
    queryKey: eventKey(scope, "guest-import-errors", { qs }),
    enabled: !!scope.eventId && !!jobId && enabled,
    queryFn: ({ signal }) =>
      readGuestBff<{
        data: GuestImportRowErrorItem[];
        meta: { nextCursor: string | null; hasMore: boolean };
      }>(scope, `import-errors?${qs}`, signal),
  });
}

export async function fetchGuestCsvExport(
  scope: EventScope,
  filters: GuestFilterState,
): Promise<{ blob: Blob; filename: string }> {
  if (!scope.eventId) throw new ReadError(404);
  const exportFilters = new URLSearchParams(buildGuestFilterQueryString(filters));
  exportFilters.delete("cursor");
  exportFilters.set("format", "csv");

  const response = await fetch(
    `/api/bff/guests/${encodeURIComponent(scope.eventId)}/export?${exportFilters.toString()}`,
    {
      cache: "no-store",
      redirect: "error",
      credentials: "same-origin",
      headers: { "x-wgms-partition": scope.partition },
    },
  );
  if (!response.ok) {
    throw new ReadError(response.status);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const fileMatch = /filename="([^"]+)"/i.exec(disposition);
  return {
    blob,
    filename: fileMatch?.[1] ?? `guests-${scope.eventId.slice(0, 8)}.csv`,
  };
}
