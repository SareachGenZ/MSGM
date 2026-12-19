import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  Inject,
  Injectable,
  Param,
  Query,
} from "@nestjs/common";
import { fetchAuthoritativePermissions, verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { ReportingDatabase } from "./reporting-database.js";
import { authoritySchema, filtersSchema, summarize } from "./summary.js";

@Injectable()
export class ReportReader {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(ReportingDatabase) private readonly database: ReportingDatabase,
  ) {}

  async authorize(
    rawId: string,
    headers: Record<string, string | undefined>,
    purpose: "dashboard" | "summary" | "export",
  ) {
    const correlationId = z.uuid().safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    const fail = (status: number, code: string) =>
      new HttpException(
        { error: { code, message: "Report request failed", fieldErrors: [] }, correlationId },
        status,
      );
    const token = this.env.INTERNAL_SERVICE_TOKEN;
    const actorId = z.uuid().safeParse(headers["x-actor-id"]).data;
    if (!token || !actorId || !verifyInternalServiceBearer(headers.authorization, token))
      throw fail(401, "UNAUTHENTICATED");
    const eventId = z.uuid().toLowerCase().safeParse(rawId).data;

    if (!eventId) throw fail(400, "BAD_REQUEST");
    const unavailable = () => fail(503, "SERVICE_UNAVAILABLE");
    const userServiceOrigin = this.env.USER_SERVICE_ORIGIN;
    if (!userServiceOrigin) throw unavailable();
    const access = await fetchAuthoritativePermissions({
      userServiceOrigin,
      internalServiceToken: token,
      userId: actorId,
      eventId,
      correlationId,
    }).catch(() => {
      throw unavailable();
    });
    if (
      !access?.isActive ||
      access.userId !== actorId ||
      !access.hasEventAccess ||
      !access.eventPermissions.includes(
        purpose === "dashboard" ? "dashboard.read" : "reports.read",
      ) ||
      (purpose === "export" && !access.eventPermissions.includes("reports.export"))
    )
      throw fail(403, "FORBIDDEN");
    const read = async <T>(origin: string | undefined, path: string, schema: z.ZodType<T>) => {
      if (!origin) throw unavailable();
      const res = await fetch(new URL("/internal/events/" + eventId + path, origin), {
        headers: {
          authorization: "Bearer " + token,
          "x-actor-id": actorId,
          ...(purpose === "export" ? { "x-report-watermark": "1" } : {}),
          "x-correlation-id": correlationId,
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      }).catch(() => {
        throw unavailable();
      });
      if (res.status === 403) throw fail(403, "FORBIDDEN");
      if (res.status === 404) throw fail(404, "NOT_FOUND");
      if (res.status !== 200) throw unavailable();
      const parsed = z.object({ data: schema }).safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw unavailable();
      return parsed.data.data;
    };
    return {
      actorId,
      eventId,
      correlationId,
      token,
      fail,
      unavailable,
      read,
      permissions: access.eventPermissions,
    };
  }

  async load(
    context: Awaited<ReturnType<ReportReader["authorize"]>>,
    filters: z.infer<typeof filtersSchema>,
    exporting = false,
  ) {
    const { eventId, correlationId, read, unavailable } = context;
    const [authority, event, dimensions] = await Promise.all([
      read(this.env.GIFT_SERVICE_ORIGIN, "/gifts/reconciliation", authoritySchema),
      read(
        this.env.EVENT_SERVICE_ORIGIN,
        "/gift-state",
        z.object({ eventId: z.literal(eventId), timezone: z.string().min(1) }),
      ),
      filters.guestCategoryId || filters.groupBy === "guestCategory"
        ? read(
            this.env.GUEST_SERVICE_ORIGIN,
            "/guests/report/categories",
            z.object({
              eventId: z.literal(eventId),
              guests: z.array(z.object({ id: z.uuid(), categoryId: z.uuid().nullable() })),
            }),
          )
        : null,
    ]);
    if (authority.eventId !== eventId) throw unavailable();
    const categories = Object.fromEntries(
      (dimensions?.guests ?? []).map((g) => [g.id, g.categoryId]),
    );
    try {
      const data = await summarize(
        this.database.get(),
        filters,
        event.timezone,
        authority,
        categories,
        exporting,
      );
      return { data, correlationId };
    } catch {
      throw unavailable();
    }
  }
}

@Controller("events/:eventId/reports")
export class SummaryController {
  constructor(@Inject(ReportReader) private readonly reader: ReportReader) {}
  @Get("summary")
  @Header("Cache-Control", "private, no-store")
  async summary(
    @Param("eventId") rawId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: unknown,
  ) {
    const context = await this.reader.authorize(rawId, headers, "summary");
    const filters = filtersSchema.safeParse(query).data;
    if (!filters) throw context.fail(400, "BAD_REQUEST");
    return this.reader.load(context, filters);
  }
}
