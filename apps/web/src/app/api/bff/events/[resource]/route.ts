import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { dashboardSchema, loadWeddings } from "@/lib/events/dashboard";
import type { Access, Summary, Wedding } from "@/lib/events/model";

function reply(status: number, data?: unknown) {
  return Response.json(data ?? { error: "Wedding data unavailable" }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params;
  if (resource !== "overview" && resource !== "options" && !z.uuid().safeParse(resource).success)
    return reply(404);
  const search = new URL(request.url).search;
  const dashboard = search === "?view=dashboard" && z.uuid().safeParse(resource).success;
  if (search && !dashboard) return reply(400);
  try {
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (request.headers.get("x-wgms-partition") !== session.cachePartition) return reply(409);
    const client = accountGateway(session.accessToken);
    const options = { signal: request.signal, correlationId: randomUUID() };
    if (resource === "overview") {
      return reply(
        200,
        await loadWeddings(async (after) =>
          client.request("/api/v1/events" + (after ? "?after=" + after : ""), options),
        ),
      );
    }
    if (dashboard) {
      const { data } = await client.request<{ data: unknown }>(
        "/api/v1/events/" + resource + "/dashboard",
        options,
      );
      const parsed = dashboardSchema.parse(data);
      if (
        parsed.eventId !== resource.toLowerCase() ||
        (parsed.guests && parsed.guests.eventId !== parsed.eventId)
      )
        return reply(404);
      return reply(200, parsed);
    }
    if (resource === "options") {
      const { data } = await client.request<{ data: Summary[] }>("/api/v1/events", options);
      return reply(
        200,
        data.map(({ id, title }) => ({ id, title })),
      );
    }
    const { data, meta } = await client.request<{ data: Wedding; meta: Access }>(
      "/api/v1/events/" + resource,
      options,
    );
    if (data.id !== resource.toLowerCase()) return reply(404);
    return reply(200, { data, meta });
  } catch (error) {
    return reply(
      error instanceof WgmsApiError && [401, 403, 404, 429].includes(error.status)
        ? error.status
        : 503,
    );
  }
}
