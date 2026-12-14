import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { parseWebServerEnv } from "@/lib/env";
import type { Wedding } from "@/lib/events/model";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Guest data unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function mapErrorStatus(error: unknown): number {
  if (error instanceof WgmsApiError && [400, 401, 403, 404, 409, 422, 429].includes(error.status)) {
    return error.status;
  }
  return 503;
}

const guestFilterKeys = [
  "q",
  "categoryId",
  "groupId",
  "expectedAttendanceStatus",
  "actualAttendanceStatus",
  "includeArchived",
  "sort",
] as const;

function pickParams(
  searchParams: URLSearchParams,
  allowed: readonly string[],
): URLSearchParams | null {
  const allowedSet = new Set(allowed);
  for (const key of searchParams.keys()) {
    if (!allowedSet.has(key)) {
      return null;
    }
  }
  const out = new URLSearchParams();
  for (const key of allowed) {
    const val = searchParams.get(key);
    if (val !== null && val !== "") {
      out.set(key, val);
    }
  }
  return out;
}

function assertEventMatch<T extends { readonly eventId: string }>(
  items: readonly T[],
  eventId: string,
): boolean {
  const target = eventId.toLowerCase();
  return items.every((item) => item.eventId.toLowerCase() === target);
}

/**
 * Strictly allowlisted same-origin BFF read and CSV download routes for event-scoped guest workflows.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string; resource: string }> },
) {
  const { eventId, resource } = await params;
  if (!z.uuid().safeParse(eventId).success) {
    return reply(404);
  }
  const normalizedEventId = eventId.toLowerCase();
  const parsedUrl = new URL(request.url);

  try {
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated") {
      return reply(session.status === "unavailable" ? 503 : 401);
    }
    if (request.headers.get("x-wgms-partition") !== session.cachePartition) {
      return reply(409);
    }

    const client = accountGateway(session.accessToken);
    const correlationId = randomUUID();
    const options = { signal: request.signal, correlationId };

    if (resource === "permissions") {
      if (parsedUrl.search) return reply(400);
      const [eventRes, permsRes] = await Promise.all([
        client.request<{ data: Wedding }>(`/api/v1/events/${normalizedEventId}`, options),
        client.request<{ data: { eventPermissions?: string[]; hasEventAccess?: boolean } }>(
          `/api/v1/me/permissions?eventId=${encodeURIComponent(normalizedEventId)}`,
          options,
        ),
      ]);
      if (eventRes.data.id.toLowerCase() !== normalizedEventId) {
        return reply(404);
      }
      const eventPerms = new Set(permsRes.data.eventPermissions ?? []);
      const status = eventRes.data.status;
      return reply(200, {
        data: {
          eventId: normalizedEventId,
          title: eventRes.data.title,
          status,
          locked: status === "ARCHIVED" || status === "CANCELLED",
          permissions: {
            canRead: eventPerms.has("guests.read"),
            canWrite: eventPerms.has("guests.write"),
            canArchive: eventPerms.has("guests.archive"),
            canImport: eventPerms.has("guests.import"),
            canManageGroups: eventPerms.has("groups.manage"),
            canExport: eventPerms.has("reports.export") && eventPerms.has("guests.read"),
          },
        },
      });
    }

    if (resource === "list") {
      const q = pickParams(parsedUrl.searchParams, [...guestFilterKeys, "limit", "cursor"]);
      if (!q) return reply(400);
      const result = await client.request<{
        data: Array<{ eventId: string }>;
        meta: { nextCursor: string | null };
      }>(`/api/v1/events/${normalizedEventId}/guests?${q.toString()}`, options);
      if (!assertEventMatch(result.data, normalizedEventId)) return reply(404);
      return reply(200, result);
    }

    if (resource === "detail") {
      const q = pickParams(parsedUrl.searchParams, ["guestId"]);
      const guestId = q?.get("guestId");
      if (!q || !guestId || !z.uuid().safeParse(guestId).success) return reply(400);
      const result = await client.request<{ data: { id: string; eventId: string } }>(
        `/api/v1/events/${normalizedEventId}/guests/${guestId}`,
        options,
      );
      if (
        result.data.eventId.toLowerCase() !== normalizedEventId ||
        result.data.id.toLowerCase() !== guestId.toLowerCase()
      ) {
        return reply(404);
      }
      return reply(200, result);
    }

    if (resource === "duplicates") {
      const q = pickParams(parsedUrl.searchParams, ["name", "phone", "email", "excludeGuestId"]);
      if (!q) return reply(400);
      const result = await client.request<unknown>(
        `/api/v1/events/${normalizedEventId}/guests/duplicates?${q.toString()}`,
        options,
      );
      return reply(200, result);
    }

    if (resource === "categories") {
      const q = pickParams(parsedUrl.searchParams, ["includeArchived"]);
      if (!q) return reply(400);
      const result = await client.request<{ data: Array<{ eventId: string }> }>(
        `/api/v1/events/${normalizedEventId}/guest-categories?${q.toString()}`,
        options,
      );
      if (!assertEventMatch(result.data, normalizedEventId)) return reply(404);
      return reply(200, result);
    }

    if (resource === "groups") {
      const q = pickParams(parsedUrl.searchParams, ["q", "limit", "cursor"]);
      if (!q) return reply(400);
      const result = await client.request<{
        data: Array<{ eventId: string }>;
        meta: { nextCursor: string | null };
      }>(`/api/v1/events/${normalizedEventId}/guest-groups?${q.toString()}`, options);
      if (!assertEventMatch(result.data, normalizedEventId)) return reply(404);
      return reply(200, result);
    }

    if (resource === "group-members") {
      const q = pickParams(parsedUrl.searchParams, ["groupId"]);
      const groupId = q?.get("groupId");
      if (!q || !groupId || !z.uuid().safeParse(groupId).success) return reply(400);
      const result = await client.request<{ data: Array<{ eventId: string }> }>(
        `/api/v1/events/${normalizedEventId}/guest-groups/${groupId}/members`,
        options,
      );
      if (!assertEventMatch(result.data, normalizedEventId)) return reply(404);
      return reply(200, result);
    }

    if (resource === "imports") {
      const q = pickParams(parsedUrl.searchParams, ["limit", "cursor"]);
      if (!q) return reply(400);
      const result = await client.request<{
        data: Array<{ eventId: string }>;
        meta: { nextCursor: string | null; hasMore: boolean };
      }>(`/api/v1/events/${normalizedEventId}/guest-imports?${q.toString()}`, options);
      if (!assertEventMatch(result.data, normalizedEventId)) return reply(404);
      return reply(200, result);
    }

    if (resource === "import-errors") {
      const q = pickParams(parsedUrl.searchParams, ["jobId", "outcome", "limit", "cursor"]);
      const jobId = q?.get("jobId");
      if (!q || !jobId || !z.uuid().safeParse(jobId).success) return reply(400);
      q.delete("jobId");
      const result = await client.request<unknown>(
        `/api/v1/events/${normalizedEventId}/guest-imports/${jobId}/errors?${q.toString()}`,
        options,
      );
      return reply(200, result);
    }

    if (resource === "export") {
      const q = pickParams(parsedUrl.searchParams, [...guestFilterKeys, "format"]);
      if (!q) return reply(400);
      const gatewayOrigin = parseWebServerEnv().API_GATEWAY_URL;
      const upstream = await fetch(
        new URL(`/api/v1/events/${normalizedEventId}/guests/export?${q.toString()}`, gatewayOrigin),
        {
          method: "GET",
          headers: {
            authorization: `Bearer ${session.accessToken}`,
            "x-correlation-id": correlationId,
          },
          cache: "no-store",
          redirect: "error",
          signal: request.signal,
        },
      );
      if (!upstream.ok) {
        return reply(
          [400, 401, 403, 404, 422, 429].includes(upstream.status) ? upstream.status : 503,
        );
      }
      const bytes = await upstream.arrayBuffer();
      const headers = new Headers({
        "content-type": upstream.headers.get("content-type") ?? "text/csv; charset=utf-8",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      });
      const disposition = upstream.headers.get("content-disposition");
      if (disposition) {
        headers.set("content-disposition", disposition);
      }
      return new Response(bytes, { status: 200, headers });
    }

    return reply(404);
  } catch (error) {
    return reply(mapErrorStatus(error));
  }
}
