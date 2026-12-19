import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { GuestService } from "./guest.service.js";
import { EventStateClient } from "./event-state.client.js";
import {
  authorizeGuestEventRequest,
  mapGuestHttpError,
  type EventScopedRequest,
} from "./guest-auth.js";
import { randomUUID } from "node:crypto";

/**
 * Private internal guest reference endpoint for downstream Invitation and Gift validation.
 */
@Controller("internal/events/:eventId/guests")
export class InternalGuestController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GuestService) private readonly guests: GuestService,
    @Inject(EventStateClient) private readonly eventState: EventStateClient,
  ) {}

  @Get("dashboard/counts")
  @Header("cache-control", "private, no-store")
  async counts(@Param("eventId") eventId: string, @Req() req: EventScopedRequest) {
    const correlationId = z.uuid().safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    try {
      await authorizeGuestEventRequest({
        env: this.env,
        eventState: this.eventState,
        req,
        eventId,
        requiredPermission: ["dashboard.read", "guests.read"],
        isWrite: false,
      });
      return {
        data: await this.guests.dashboardCounts(eventId),
        correlationId,
      };
    } catch (error) {
      throw mapGuestHttpError(error, correlationId);
    }
  }

  @Get("report/categories")
  @Header("cache-control", "private, no-store")
  async categories(@Param("eventId") eventId: string, @Req() req: EventScopedRequest) {
    const correlationId = z.uuid().safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    try {
      await authorizeGuestEventRequest({
        env: this.env,
        eventState: this.eventState,
        req,
        eventId,
        requiredPermission: "reports.read",
        isWrite: false,
      });
      return {
        data: { eventId, guests: await this.guests.reportCategories(eventId) },
        correlationId,
      };
    } catch (error) {
      throw mapGuestHttpError(error, correlationId);
    }
  }

  @Get(":guestId")
  @Header("cache-control", "no-store")
  async readReference(
    @Param("eventId") eventId: string,
    @Param("guestId") guestId: string,
    @Headers("authorization") bearer?: string,
  ) {
    if (
      !verifyInternalServiceBearer(bearer, this.env.INTERNAL_SERVICE_TOKEN) ||
      !z.uuid().safeParse(eventId).success ||
      !z.uuid().safeParse(guestId).success
    ) {
      throw new NotFoundException();
    }
    if (!this.env.DATABASE_URL) {
      throw new ServiceUnavailableException();
    }
    const data = await this.guests.readReference(eventId, guestId);
    return { data };
  }
}
