import { randomUUID } from "node:crypto";
import { BadRequestException, HttpException, ServiceUnavailableException } from "@nestjs/common";
import {
  AuthzDependencyUnavailableError,
  AuthzForbiddenError,
  AuthzUnauthenticatedError,
  authorizeServiceRequest,
  fetchAuthoritativePermissions,
  verifyInternalServiceBearer,
} from "@wgms/authz";
import { z } from "zod";
import type { ServiceEnv } from "./config/env.js";
import type { EventStateClient } from "./event-state.client.js";

export interface EventScopedRequest {
  headers: Record<string, string | undefined>;
  query: Record<string, unknown>;
}

const ERROR_CODES: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

/**
 * Authenticates the internal gateway call, enforces EVENT-scoped RBAC via user-service,
 * and checks event existence / read-only state via event-service.
 */
export async function authorizeGuestEventRequest(params: {
  readonly env: ServiceEnv;
  readonly eventState: EventStateClient;
  readonly req: EventScopedRequest;
  readonly eventId: string;
  readonly requiredPermission: string | readonly string[];
  readonly isWrite: boolean;
  readonly allowQuery?: boolean;
}): Promise<{ actorId: string; correlationId: string }> {
  const correlationId =
    z.uuid().safeParse(params.req.headers["x-correlation-id"]).data ?? randomUUID();
  const actorId = params.req.headers["x-actor-id"];
  const { USER_SERVICE_ORIGIN: userOrigin, INTERNAL_SERVICE_TOKEN: internalToken } = params.env;

  if (
    !internalToken ||
    !userOrigin ||
    !params.env.EVENT_SERVICE_ORIGIN ||
    !params.env.DATABASE_URL
  ) {
    throw new ServiceUnavailableException("Guest service unavailable");
  }
  if (!actorId || !verifyInternalServiceBearer(params.req.headers.authorization, internalToken)) {
    throw new AuthzUnauthenticatedError();
  }
  if (!z.uuid().safeParse(params.eventId).success) {
    throw new BadRequestException("Invalid event ID");
  }
  if (!params.allowQuery && Object.keys(params.req.query).length > 0) {
    throw new BadRequestException("Unexpected query parameters");
  }

  const requiredList = Array.isArray(params.requiredPermission)
    ? params.requiredPermission
    : [params.requiredPermission];

  const snapshot = await authorizeServiceRequest({
    internalServiceBearerValid: true,
    actorUserId: actorId,
    scope: "EVENT",
    routeEventId: params.eventId,
    requiredPermission: requiredList[0],
    resolvePermissions: (userId) =>
      fetchAuthoritativePermissions({
        userServiceOrigin: userOrigin,
        internalServiceToken: internalToken,
        userId,
        eventId: params.eventId,
        correlationId,
      }),
  });

  if (requiredList.some((perm) => !snapshot.eventPermissions.includes(perm))) {
    throw new AuthzForbiddenError();
  }

  await params.eventState.check(params.eventId, params.isWrite, correlationId);
  return { actorId, correlationId };
}

export function mapGuestHttpError(error: unknown, correlationId: string): HttpException {
  const authError =
    error instanceof AuthzUnauthenticatedError ||
    error instanceof AuthzForbiddenError ||
    error instanceof AuthzDependencyUnavailableError;
  const status = authError
    ? error.status
    : error instanceof HttpException
      ? error.getStatus()
      : 503;
  const message =
    authError || error instanceof HttpException ? error.message : "Guest service unavailable";
  return new HttpException(
    {
      error: { code: ERROR_CODES[status] ?? "SERVICE_UNAVAILABLE", message, fieldErrors: [] },
      correlationId,
    },
    status,
  );
}
