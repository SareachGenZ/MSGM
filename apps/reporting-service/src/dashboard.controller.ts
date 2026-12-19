import { Controller, Get, Header, Headers, Inject, Param, Query } from "@nestjs/common";
import { EVENT_STATUSES } from "@wgms/contracts";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { ReportingDatabase } from "./reporting-database.js";
import { ReportReader } from "./summary.controller.js";
import { giftMetrics } from "./dashboard.js";

const dates = z
  .strictObject({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine((f) => !f.from || !f.to || f.from <= f.to);
const count = z.int().nonnegative();

@Controller("events/:eventId")
export class DashboardController {
  constructor(
    @Inject(ReportReader) private readonly reader: ReportReader,
    @Inject(ReportingDatabase) private readonly database: ReportingDatabase,
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
  ) {}

  @Get("dashboard")
  @Header("Cache-Control", "private, no-store")
  async dashboard(
    @Param("eventId") rawId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: unknown,
  ) {
    const { eventId, correlationId, permissions, read, fail, unavailable } =
      await this.reader.authorize(rawId, headers, "dashboard");
    const filters = dates.safeParse(query).data;
    if (!filters) throw fail(400, "BAD_REQUEST");
    const [event, guests] = await Promise.all([
      read(
        this.env.EVENT_SERVICE_ORIGIN,
        "/gift-state",
        z.object({
          eventId: z.literal(eventId),
          timezone: z.string().min(1),
          status: z.enum(EVENT_STATUSES),
        }),
      ),
      permissions.includes("guests.read")
        ? read(
            this.env.GUEST_SERVICE_ORIGIN,
            "/guests/dashboard/counts",
            z.object({
              eventId: z.literal(eventId),
              registered: count,
              confirmed: count,
              pendingRsvps: count,
            }),
          )
        : null,
    ]);
    try {
      const gifts = permissions.includes("gifts.read")
        ? await giftMetrics(
            this.database.get(),
            eventId,
            event.timezone,
            filters,
            permissions.includes("reports.read"),
          )
        : null;
      return {
        data: {
          eventId,
          timezone: event.timezone,
          filters,
          checkedAt: new Date().toISOString(),
          ...(permissions.includes("events.read") ? { status: event.status } : {}),
          ...(guests ? { guests } : {}),
          ...(gifts ? { gifts } : {}),
        },
        correlationId,
      };
    } catch {
      throw unavailable();
    }
  }
}
