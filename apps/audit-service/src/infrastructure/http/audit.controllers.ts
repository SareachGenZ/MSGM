import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AuthzDependencyUnavailableError,
  AuthzForbiddenError,
  AuthzUnauthenticatedError,
  fetchAuthoritativePermissions,
  verifyInternalServiceBearer,
} from "@wgms/authz";
import { AuditService } from "../../application/audit/audit.service.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
import {
  auditLogQuerySchema,
  eventAuditQuerySchema,
} from "../../domain/audit/audit-entry.entity.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveCorrelationId(headerValue: string | undefined): string {
  if (typeof headerValue === "string" && UUID_REGEX.test(headerValue.trim())) {
    return headerValue.trim();
  }
  return randomUUID();
}

function buildErrorException(
  status: number,
  code: string,
  message: string,
  correlationId: string,
): HttpException {
  return new HttpException(
    {
      error: {
        code,
        message,
        fieldErrors: [],
      },
      correlationId,
    },
    status,
  );
}

async function authorizeAuditRead(params: {
  env: ServiceEnv;
  authorizationHeader: string | undefined;
  actorIdHeader: string | undefined;
  requiredPermission: "audit.read.platform" | "audit.read.event";
  eventId?: string;
  correlationId: string;
}): Promise<string> {
  if (!verifyInternalServiceBearer(params.authorizationHeader, params.env.INTERNAL_SERVICE_TOKEN)) {
    throw buildErrorException(
      401,
      "UNAUTHENTICATED",
      "Authentication required",
      params.correlationId,
    );
  }
  const actorId = typeof params.actorIdHeader === "string" ? params.actorIdHeader.trim() : "";
  if (!UUID_REGEX.test(actorId)) {
    throw buildErrorException(
      401,
      "UNAUTHENTICATED",
      "Authenticated actor required",
      params.correlationId,
    );
  }

  if (params.env.USER_SERVICE_ORIGIN && params.env.INTERNAL_SERVICE_TOKEN) {
    try {
      const snapshot = await fetchAuthoritativePermissions({
        userServiceOrigin: params.env.USER_SERVICE_ORIGIN,
        internalServiceToken: params.env.INTERNAL_SERVICE_TOKEN,
        userId: actorId,
        eventId: params.eventId,
        correlationId: params.correlationId,
      });
      if (!snapshot || !snapshot.isActive || snapshot.userId !== actorId) {
        throw buildErrorException(
          401,
          "UNAUTHENTICATED",
          "Account is inactive or unknown",
          params.correlationId,
        );
      }
      if (params.requiredPermission === "audit.read.platform") {
        if (!snapshot.platformPermissions.includes("audit.read.platform")) {
          throw buildErrorException(
            403,
            "FORBIDDEN",
            "Insufficient permissions",
            params.correlationId,
          );
        }
      } else {
        if (!snapshot.hasEventAccess || !snapshot.eventPermissions.includes("audit.read.event")) {
          throw buildErrorException(
            403,
            "FORBIDDEN",
            "Insufficient permissions",
            params.correlationId,
          );
        }
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof AuthzUnauthenticatedError) {
        throw buildErrorException(
          401,
          "UNAUTHENTICATED",
          "Account is inactive or unknown",
          params.correlationId,
        );
      }
      if (error instanceof AuthzForbiddenError) {
        throw buildErrorException(403, "FORBIDDEN", error.message, params.correlationId);
      }
      if (error instanceof AuthzDependencyUnavailableError) {
        throw buildErrorException(
          503,
          "SERVICE_UNAVAILABLE",
          "Authorization service unavailable",
          params.correlationId,
        );
      }
      throw buildErrorException(
        503,
        "SERVICE_UNAVAILABLE",
        "Authorization service unavailable",
        params.correlationId,
      );
    }
  } else {
    throw buildErrorException(
      503,
      "SERVICE_UNAVAILABLE",
      "Authorization service unavailable",
      params.correlationId,
    );
  }

  return actorId;
}

/**
 * Authorized read-only audit history endpoints (Design §6.1 & D03).
 */
@Controller()
export class AuditQueryController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get("admin/audit-logs")
  @Header("cache-control", "no-store")
  async listPlatformAuditLogs(
    @Query() query: Record<string, unknown>,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    await authorizeAuditRead({
      env: this.env,
      authorizationHeader,
      actorIdHeader,
      requiredPermission: "audit.read.platform",
      correlationId,
    });
    const parsed = auditLogQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid audit log query", correlationId);
    }

    const page = await this.audit.queryPlatformAuditLogs(parsed.data);
    return {
      data: page.items,
      meta: {
        nextCursor: page.nextCursor ? JSON.stringify(page.nextCursor) : null,
        hasMore: page.hasMore,
      },
      correlationId,
    };
  }

  @Get("events/:eventId/audit-logs")
  @Header("cache-control", "no-store")
  async listEventAuditLogs(
    @Param("eventId") eventId: string,
    @Query() query: Record<string, unknown>,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    if (!UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }
    await authorizeAuditRead({
      env: this.env,
      authorizationHeader,
      actorIdHeader,
      requiredPermission: "audit.read.event",
      eventId,
      correlationId,
    });
    const parsed = eventAuditQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid audit log query", correlationId);
    }

    const page = await this.audit.queryEventAuditLogs(eventId, parsed.data);
    return {
      data: page.items,
      meta: {
        nextCursor: page.nextCursor ? JSON.stringify(page.nextCursor) : null,
        hasMore: page.hasMore,
      },
      correlationId,
    };
  }
}

/**
 * Private internal event ingestion endpoint concealed behind INTERNAL_SERVICE_TOKEN.
 */
@Controller("internal/audit")
export class InternalAuditController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Post("events")
  @HttpCode(202)
  @Header("cache-control", "no-store")
  async ingestEvent(
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    if (!verifyInternalServiceBearer(authorizationHeader, this.env.INTERNAL_SERVICE_TOKEN)) {
      throw buildErrorException(404, "NOT_FOUND", "Resource not found", correlationId);
    }

    try {
      const outcome = await this.audit.recordIncomingEvent(body);
      return { data: outcome, correlationId };
    } catch {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid audit event envelope",
        correlationId,
      );
    }
  }
}
