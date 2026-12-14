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
import { EventDetails } from "./event-details.js";

// User owns staff grants. Only disclose the lifecycle state needed for admission.
@Controller("internal/events")
export class StaffStateController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(EventDetails) private readonly details: EventDetails,
  ) {}
  @Get(":eventId/gift-state")
  @Header("cache-control", "no-store")
  async giftState(@Param("eventId") eventId: string, @Headers("authorization") bearer?: string) {
    this.check(eventId, bearer);
    const data = await this.details.giftState(eventId).catch(() => {
      throw new ServiceUnavailableException();
    });
    if (!data) throw new NotFoundException();
    return { data };
  }

  private check(eventId: string, bearer?: string) {
    if (
      !verifyInternalServiceBearer(bearer, this.env.INTERNAL_SERVICE_TOKEN) ||
      !z.uuid().safeParse(eventId).success
    )
      throw new NotFoundException();
    if (!this.env.DATABASE_URL) throw new ServiceUnavailableException();
  }

  @Get(":eventId/staff-state")
  @Header("cache-control", "no-store")
  async state(@Param("eventId") eventId: string, @Headers("authorization") bearer?: string) {
    this.check(eventId, bearer);
    const data = await this.details.staffState(eventId).catch(() => {
      throw new ServiceUnavailableException();
    });
    if (!data) throw new NotFoundException();
    return { data };
  }
}
