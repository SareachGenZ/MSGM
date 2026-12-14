import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { GuestService } from "./guest.service.js";

/**
 * Private internal guest reference endpoint for downstream Invitation and Gift validation.
 */
@Controller("internal/events/:eventId/guests")
export class InternalGuestController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GuestService) private readonly guests: GuestService,
  ) {}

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
