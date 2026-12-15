import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { uuidSchema } from "@wgms/validation";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { GiftDecisions } from "./decisions.js";

@Controller("internal/events/:eventId/gifts/:giftId/decisions")
export class DecisionController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GiftDecisions) private readonly decisions: GiftDecisions,
  ) {}
  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async decide(
    @Param("eventId") eventId: string,
    @Param("giftId") giftId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Body() body: unknown,
    @Query() query: Record<string, unknown>,
  ) {
    if (!verifyInternalServiceBearer(headers.authorization, this.env.INTERNAL_SERVICE_TOKEN))
      throw new UnauthorizedException();
    if (Object.keys(query).length) throw new BadRequestException();
    const correlationId = uuidSchema.safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const data = await this.decisions.decide(
        {
          eventId,
          giftId,
          actorId: headers["x-actor-id"],
          commandId: headers["idempotency-key"],
          correlationId,
        },
        body,
      );
      return { data, correlationId };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException("Decision unavailable", 503);
    }
  }
}
