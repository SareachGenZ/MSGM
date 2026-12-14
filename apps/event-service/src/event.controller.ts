import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Patch,
  Post,
  HttpCode,
  Header,
  HttpException,
  Inject,
  Req,
  BadRequestException,
  ServiceUnavailableException,
  ForbiddenException,
} from "@nestjs/common";
import {
  authorizeServiceRequest,
  verifyInternalServiceBearer,
  fetchAuthoritativePermissions,
  AuthzUnauthenticatedError,
  AuthzForbiddenError,
  AuthzDependencyUnavailableError,
} from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { UserOwnerClient } from "./owner-client.js";
import { EventDetails } from "./event-details.js";

interface EventRequest {
  params: { eventId: string };
  headers: Record<string, string | undefined>;
  query: Record<string, unknown>;
  body: unknown;
}

@Controller("events")
export class EventController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(EventDetails) private readonly details: EventDetails,
  ) {}

  @Get(":eventId")
  @Header("Cache-Control", "private, no-store")
  read(@Req() req: EventRequest) {
    return this.handle(req, "metadata", false);
  }

  @Patch(":eventId")
  @Header("Cache-Control", "private, no-store")
  update(@Req() req: EventRequest) {
    return this.handle(req, "metadata", true);
  }

  @Get(":eventId/settings")
  @Header("Cache-Control", "private, no-store")
  readSettings(@Req() req: EventRequest) {
    return this.handle(req, "settings", false);
  }

  @Patch(":eventId/settings")
  @Header("Cache-Control", "private, no-store")
  updateSettings(@Req() req: EventRequest) {
    return this.handle(req, "settings", true);
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: EventRequest) {
    return this.handle(req, "directory", false);
  }
  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@Req() req: EventRequest) {
    return this.handle(req, "directory", true);
  }
  @Post(":eventId/transitions")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  transition(@Req() req: EventRequest) {
    return this.handle(req, "transition", true);
  }

  private async handle(
    req: EventRequest,
    resource: "metadata" | "settings" | "directory" | "transition",
    write: boolean,
  ) {
    const correlationId = z.uuid().safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    const actorId = req.headers["x-actor-id"];
    const { eventId } = req.params;
    const { USER_SERVICE_ORIGIN: userServiceOrigin, INTERNAL_SERVICE_TOKEN: internalServiceToken } =
      this.env;
    try {
      if (!internalServiceToken || !userServiceOrigin || !this.env.DATABASE_URL)
        throw new ServiceUnavailableException("Event service unavailable");
      if (!actorId || !verifyInternalServiceBearer(req.headers.authorization, internalServiceToken))
        throw new AuthzUnauthenticatedError();
      if (resource === "directory") {
        if (!z.uuid().safeParse(actorId).success) throw new AuthzUnauthenticatedError();
        const client = new UserOwnerClient(new URL(userServiceOrigin).origin, internalServiceToken);
        if (!write) return await this.details.directory(client, actorId, correlationId, req.query);
        if (Object.keys(req.query).length) throw new BadRequestException("Unexpected query");
        return {
          data: await this.details.create(
            client,
            actorId,
            correlationId,
            req.headers["idempotency-key"] ?? "",
            req.body,
          ),
          correlationId,
        };
      }
      if (Object.keys(req.query).length) throw new BadRequestException("Unexpected event query");
      const snapshot = await authorizeServiceRequest({
        internalServiceBearerValid: true,
        actorUserId: actorId,
        scope: "EVENT",
        routeEventId: eventId,
        requiredPermission:
          resource === "transition"
            ? "events.transition"
            : resource === "settings"
              ? "settings.event.manage"
              : write
                ? "events.update"
                : "events.read",
        resolvePermissions: (userId) =>
          fetchAuthoritativePermissions({
            userServiceOrigin,
            internalServiceToken,
            userId,
            eventId,
            correlationId,
          }),
      });
      if (snapshot.userId !== actorId) throw new ForbiddenException("Event access denied");
      const role =
        snapshot.eventRoles?.find((name) => name === "OWNER") ??
        snapshot.eventRoles?.find((name) => name === "EVENT_ADMIN");
      if (resource === "transition") {
        if (!role) throw new ForbiddenException("Event transition denied");
        const data = await this.details.transition(
          { actorId, eventId, role, active: true, permissions: snapshot.eventPermissions },
          correlationId,
          req.body,
        );
        return { data, correlationId };
      }
      const data = write
        ? await this.details.update(eventId, resource, req.body, actorId, correlationId)
        : await this.details.read(eventId, resource);
      if (resource === "metadata" && !write)
        return {
          data,
          correlationId,
          meta: {
            canEdit: snapshot.eventPermissions.includes("events.update"),
            canTransition: !!role && snapshot.eventPermissions.includes("events.transition"),
            archiveReady: false,
          },
        };
      return { data, correlationId };
    } catch (error) {
      const authError =
        error instanceof AuthzUnauthenticatedError ||
        error instanceof AuthzForbiddenError ||
        error instanceof AuthzDependencyUnavailableError;
      const status = authError
        ? error.status
        : error instanceof HttpException
          ? error.getStatus()
          : 503;
      const codes: Record<number, string> = {
        400: "BAD_REQUEST",
        422: "VALIDATION_ERROR",
        401: "UNAUTHENTICATED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        503: "SERVICE_UNAVAILABLE",
      };
      const message =
        authError || error instanceof HttpException ? error.message : "Event service unavailable";
      throw new HttpException(
        { error: { code: codes[status], message, fieldErrors: [] }, correlationId },
        status,
      );
    }
  }
}
