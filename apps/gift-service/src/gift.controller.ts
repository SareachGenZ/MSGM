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
  GiftCorrectionReceipt,
  GiftCorrectionDecisionReceipt,
  GiftResubmissionReceipt,
} from "@wgms/contracts";
import { idempotencyKeySchema, uuidSchema } from "@wgms/validation";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { GiftSubmission } from "./submission.js";
import { GiftCorrections } from "./corrections.js";
import { GiftReads } from "./gift-reads.js";

const codes: Partial<Record<number, ApiErrorCode>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "IDEMPOTENCY_CONFLICT",
  422: "VALIDATION_ERROR",
};

@Controller("internal/events/:eventId/gifts")
export class ReconciliationController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GiftReads) private readonly reads: GiftReads,
  ) {}

  @Get("reconciliation")
  @Header("Cache-Control", "private, no-store")
  async reconcile(
    @Param("eventId") eventId: string,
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
      if (!uuidSchema.safeParse(eventId).success || Object.keys(query).length)
        throw new BadRequestException();
      return await this.reads.reconcile(
        eventId.toLowerCase(),
        actorId.toLowerCase(),
        correlationId,
        headers["x-report-watermark"] === "1",
      );
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      throw new HttpException(
        {
          error: {
            code: codes[status] ?? "SERVICE_UNAVAILABLE",
            message: "Reconciliation unavailable",
            fieldErrors: [],
          },
          correlationId,
        } satisfies ApiErrorEnvelope,
        status,
      );
    }
  }
}

@Controller("events/:eventId")
export class GiftController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GiftSubmission) private readonly submission: GiftSubmission,
    @Inject(GiftCorrections) private readonly corrections: GiftCorrections,
    @Inject(GiftReads) private readonly reads: GiftReads,
  ) {}

  @Get(["gifts", "gifts/:resource"])
  @Header("Cache-Control", "private, no-store")
  async read(
    @Param("eventId") eventId: string,
    @Param("resource") resource: string | undefined,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
  ) {
    return this.load(eventId, resource, headers, query, false);
  }

  @Get("gifts/:giftId/history")
  @Header("Cache-Control", "private, no-store")
  history(
    @Param("eventId") eventId: string,
    @Param("giftId") giftId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
  ) {
    return this.load(eventId, giftId, headers, query, "history");
  }

  // Gateway exposes only the list. Collection checks a single target privately.
  @Get(["review-queue", "review-queue/:target"])
  @Header("Cache-Control", "private, no-store")
  review(
    @Param("eventId") eventId: string,
    @Param("target") target: string | undefined,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
  ) {
    return this.load(eventId, target, headers, query, true);
  }

  @Get("collection-sessions/:sessionId/summary")
  @Header("Cache-Control", "private, no-store")
  summary(
    @Param("eventId") eventId: string,
    @Param("sessionId") sessionId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
  ) {
    return this.load(eventId, sessionId, headers, query, "summary");
  }
  private async load(
    eventId: string,
    resource: string | undefined,
    headers: Record<string, string | undefined>,
    query: Record<string, unknown>,
    review: boolean | "summary" | "history",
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
      if (review === "history") {
        if (!resource || !uuidSchema.safeParse(resource).success) throw new BadRequestException();
        return await this.reads.history(
          eventId.toLowerCase(),
          resource.toLowerCase(),
          actorId.toLowerCase(),
          correlationId,
          query,
        );
      }
      if (review === "summary") {
        if (!resource || Object.keys(query).length) throw new BadRequestException();
        return await this.reads.summary(
          eventId.toLowerCase(),
          resource.toLowerCase(),
          actorId.toLowerCase(),
          correlationId,
        );
      }
      return await this.reads.read(
        eventId.toLowerCase(),
        actorId.toLowerCase(),
        correlationId,
        resource,
        query,
        review,
      );
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      throw new HttpException(
        {
          error: {
            code: status === 409 ? "VERSION_CONFLICT" : (codes[status] ?? "SERVICE_UNAVAILABLE"),
            message: "Gift data unavailable",
            fieldErrors: [],
          },
          correlationId,
        },
        status,
      );
    }
  }

  @Post("gifts/:giftId/corrections/:correctionId/decision")
  @Header("Cache-Control", "private, no-store")
  decideCorrection(
    @Param("eventId") eventId: string,
    @Param("giftId") giftId: string,
    @Param("correctionId") correctionId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
    @Body() input: unknown,
  ) {
    return this.write(eventId, headers, query, input, giftId, { correctionId });
  }

  @Post("gifts/:giftId/corrections")
  @Header("Cache-Control", "private, no-store")
  propose(
    @Param("eventId") eventId: string,
    @Param("giftId") giftId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
    @Body() input: unknown,
  ) {
    return this.write(eventId, headers, query, input, giftId, "propose");
  }

  @Post(["gifts", "gifts/:giftId/resubmit"])
  @Header("Cache-Control", "private, no-store")
  async create(
    @Param("eventId") eventId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Query() query: Record<string, unknown>,
    @Body() input: unknown,
    @Param("giftId") giftId?: string,
  ) {
    return this.write(eventId, headers, query, input, giftId, "submit");
  }

  private async write(
    eventId: string,
    headers: Record<string, string | undefined>,
    query: Record<string, unknown>,
    input: unknown,
    giftId: string | undefined,
    action: "submit" | "propose" | { correctionId: string },
  ): Promise<
    ApiSuccessEnvelope<
      | GiftSummaryDto
      | GiftResubmissionReceipt
      | GiftCorrectionReceipt
      | GiftCorrectionDecisionReceipt
    >
  > {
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
      const context = { actorId, eventId, correlationId, idempotencyKey };
      if (typeof action === "object") {
        const data = await this.corrections.decide(
          { ...context, giftId, correctionId: action.correctionId },
          input,
        );
        return { data, correlationId };
      }
      const data =
        action === "propose"
          ? await this.corrections.request({ ...context, giftId }, input)
          : giftId
            ? await this.submission.resubmit(context, giftId, input)
            : await this.submission.submit(context, input);
      return { data, correlationId };
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 503;
      const code = giftId && status === 409 ? "CONFLICT" : (codes[status] ?? "SERVICE_UNAVAILABLE");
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
