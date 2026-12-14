import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import type {
  ApiErrorCode,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  GiftSummaryDto,
} from "@wgms/contracts";
import { idempotencyKeySchema, uuidSchema } from "@wgms/validation";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { GiftSubmission } from "./submission.js";
import { GiftReads } from "./gift-reads.js";

const codes: Partial<Record<number, ApiErrorCode>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "IDEMPOTENCY_CONFLICT",
  422: "VALIDATION_ERROR",
};

@Controller("events/:eventId/gifts")
export class GiftController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GiftSubmission) private readonly submission: GiftSubmission,
    @Inject(GiftReads) private readonly reads: GiftReads,
  ) {}

  @Get(["", ":resource"])
  @Header("Cache-Control", "private, no-store")
  async read(
    @Param("eventId") eventId: string,
    @Param("resource") resource: string | undefined,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
  ) {
    const correlationId = uuidSchema.safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const actorId = uuidSchema.safeParse(headers["x-actor-id"]).data;
      if (
        !verifyInternalServiceBearer(headers.authorization, this.env.INTERNAL_SERVICE_TOKEN) ||
        !actorId
      )
        throw new UnauthorizedException();
      if (!uuidSchema.safeParse(eventId).success) throw new BadRequestException();
      return await this.reads.read(
        eventId.toLowerCase(),
        actorId.toLowerCase(),
        correlationId,
        resource,
        query,
      );
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      throw new HttpException(
        {
          error: {
            code: codes[status] ?? "SERVICE_UNAVAILABLE",
            message: "Gift data unavailable",
            fieldErrors: [],
          },
          correlationId,
        },
        status,
      );
    }
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
  async create(
    @Param("eventId") eventId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
    @Body() input: unknown,
  ): Promise<ApiSuccessEnvelope<GiftSummaryDto>> {
    const correlationId = uuidSchema.safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const actorId = uuidSchema.safeParse(headers["x-actor-id"]).data;
      if (
        !verifyInternalServiceBearer(headers.authorization, this.env.INTERNAL_SERVICE_TOKEN) ||
        !actorId
      )
        throw new UnauthorizedException("Authentication required");
      const idempotencyKey = idempotencyKeySchema.safeParse(headers["idempotency-key"]).data;
      if (!idempotencyKey) throw new BadRequestException("A UUID Idempotency-Key is required");
      if (!uuidSchema.safeParse(eventId).success || Object.keys(query).length)
        throw new BadRequestException("Invalid gift request");
      const data = await this.submission.submit(
        { actorId, eventId, correlationId, idempotencyKey },
        input,
      );
      return { data, correlationId };
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      const code = codes[status] ?? "SERVICE_UNAVAILABLE";
      const message =
        error instanceof HttpException && status < 500
          ? error.message
          : "Gift submission unavailable";
      throw new HttpException(
        {
          error: { code, message, fieldErrors: [] },
          correlationId,
        } satisfies ApiErrorEnvelope,
        status,
      );
    }
  }
}
