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
  UnprocessableEntityException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import type { ApiErrorCode, ApiErrorEnvelope } from "@wgms/contracts";
import { giftDecisionRequestSchema, idempotencyKeySchema, uuidSchema } from "@wgms/validation";
import { CollectionDatabase } from "./admission.controller.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { requestReview } from "./review-request.js";

const errors: Partial<Record<number, ApiErrorCode>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
};

@Controller("events/:eventId/gifts/:giftId/decisions")
export class ReviewController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(CollectionDatabase) private readonly db: CollectionDatabase,
  ) {}
  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async submit(
    @Param("eventId") eventId: string,
    @Param("giftId") giftId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Body() body: unknown,
    @Query() query: Record<string, unknown>,
  ) {
    const correlationId = uuidSchema.safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const actorId = uuidSchema.safeParse(headers["x-actor-id"]).data;
      if (
        !actorId ||
        !verifyInternalServiceBearer(headers.authorization, this.env.INTERNAL_SERVICE_TOKEN)
      )
        throw new UnauthorizedException();
      const idempotencyKey = idempotencyKeySchema.safeParse(headers["idempotency-key"]).data;
      if (
        !idempotencyKey ||
        !uuidSchema.safeParse(eventId).success ||
        !uuidSchema.safeParse(giftId).success ||
        Object.keys(query).length
      )
        throw new BadRequestException();
      const request = giftDecisionRequestSchema.safeParse(body);
      if (!request.success) throw new UnprocessableEntityException("Invalid review request");
      const data = await requestReview(
        this.db,
        this.env,
        {
          eventId: eventId.toLowerCase(),
          giftId: giftId.toLowerCase(),
          actorId: actorId.toLowerCase(),
          idempotencyKey,
          correlationId,
        },
        request.data,
      );
      return { data, correlationId };
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      const message =
        error instanceof HttpException && status < 500 ? error.message : "Review unavailable";
      throw new HttpException(
        {
          error: { code: errors[status] ?? "SERVICE_UNAVAILABLE", message, fieldErrors: [] },
          correlationId,
        } satisfies ApiErrorEnvelope,
        status,
      );
    }
  }
}
