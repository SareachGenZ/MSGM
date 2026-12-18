import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { exportSchema, jobSchema, querySchema, reportSchema } from "@/lib/reports/model";

const noStore = { "Cache-Control": "private, no-store" };
function reply(status: number, data?: unknown) {
  return Response.json(data === undefined ? { error: "Report unavailable" } : { data }, {
    status,
    headers: noStore,
  });
}
async function handle(
  req: Request,
  { params }: { params: Promise<{ eventId: string; parts: string[] }> },
) {
  const { eventId, parts } = await params;
  const [resource, jobId, action] = parts;
  const post = req.method === "POST";
  const access = !post && resource === "access" && parts.length === 1;
  const summary = !post && resource === "summary" && parts.length === 1;
  const create = post && resource === "exports" && parts.length === 1;
  const job = resource === "exports" && z.uuid().safeParse(jobId).success;
  const download = post && job && parts.length === 3 && action === "download";
  if (
    !z.uuid().safeParse(eventId).success ||
    !(access || summary || create || download || (!post && job && parts.length === 2))
  )
    return reply(404);
  const query = new URL(req.url).searchParams;
  if (
    (!summary && query.size) ||
    [...query.keys()].some((k) => query.getAll(k).length !== 1) ||
    !querySchema.safeParse(Object.fromEntries(query)).success
  )
    return reply(400);
  try {
    const env = parseWebServerEnv();
    if (post) assertSameOriginMutation(req, env);
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== session.cachePartition) return reply(409);
    const headers = new Headers({
      authorization: "Bearer " + session.accessToken,
      "x-correlation-id": randomUUID(),
    });
    let body: string | undefined;
    if (create) {
      const key = z.uuid().safeParse(req.headers.get("idempotency-key")).data;
      const input = exportSchema.safeParse(await req.json().catch(() => null)).data;
      if (!key || !input) return reply(422);
      headers.set("idempotency-key", key);
      headers.set("content-type", "application/json");
      body = JSON.stringify(input);
    }
    const path = access
      ? "me/permissions?eventId=" + eventId
      : "events/" + eventId + "/reports/" + parts.join("/") + (query.size ? "?" + query : "");
    const res = await fetch(new URL("/api/v1/" + path, env.API_GATEWAY_URL), {
      method: req.method,
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: req.signal,
    });
    if (!res.ok)
      return reply([400, 401, 403, 404, 409, 422, 429].includes(res.status) ? res.status : 503);
    if (download) {
      const type = res.headers.get("content-type")?.split(";")[0];
      const ext =
        type === "application/pdf"
          ? "pdf"
          : type === "text/csv"
            ? "csv"
            : type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              ? "xlsx"
              : null;
      if (!ext || !type || !res.body || res.status !== 200) return reply(503);
      return new Response(res.body, {
        headers: {
          ...noStore,
          "Content-Type": type,
          "Content-Disposition": 'attachment; filename="gift-summary-' + jobId + "." + ext + '"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const { data } = await res.json();
    if (access) {
      const p = z
        .object({ eventPermissions: z.array(z.string()), hasEventAccess: z.boolean() })
        .parse(data);
      const read = p.hasEventAccess && p.eventPermissions.includes("reports.read");
      return reply(200, { read, export: read && p.eventPermissions.includes("reports.export") });
    }
    const item = summary ? reportSchema.parse(data) : jobSchema.parse(data);
    if (item.eventId !== eventId || (jobId && (!("jobId" in item) || item.jobId !== jobId)))
      return reply(404);
    return reply(create ? 202 : 200, item);
  } catch (e) {
    return reply(e instanceof CsrfOriginError ? 403 : 503);
  }
}
export const GET = handle;
export const POST = handle;
