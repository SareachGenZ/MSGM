import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { RbacService } from "../../application/rbac/rbac.service.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
import {
  EventReadOnlyError,
  AssignmentAlreadyExistsError,
  AssignmentNotFoundError,
  AssignmentVersionConflictError,
  assignPlatformRoleSchema,
  bootstrapOwnerAssignmentSchema,
  createEventAssignmentSchema,
  createRoleSchema,
  DelegationCeilingExceededError,
  InvalidPermissionScopeError,
  revokeEventAssignmentSchema,
  RoleAlreadyExistsError,
  RoleNotFoundError,
  RoleVersionConflictError,
  setRolePermissionsSchema,
  SystemRoleImmutableError,
  TargetUserInactiveError,
  updateEventAssignmentSchema,
  updateRoleSchema,
} from "../../domain/rbac/rbac.entity.js";
import { UserNotFoundError } from "../../domain/users/user.entity.js";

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

function requireAuthenticatedActorId(
  env: ServiceEnv,
  authorizationHeader: string | undefined,
  actorIdHeader: string | undefined,
  correlationId: string,
): string {
  if (!verifyInternalServiceBearer(authorizationHeader, env.INTERNAL_SERVICE_TOKEN)) {
    throw buildErrorException(401, "UNAUTHENTICATED", "Authentication required", correlationId);
  }
  const actorId = typeof actorIdHeader === "string" ? actorIdHeader.trim() : "";
  if (!UUID_REGEX.test(actorId)) {
    throw buildErrorException(
      401,
      "UNAUTHENTICATED",
      "Authenticated actor required",
      correlationId,
    );
  }
  return actorId;
}

function mapRbacError(error: unknown, correlationId: string): HttpException {
  if (
    error instanceof DelegationCeilingExceededError ||
    error instanceof SystemRoleImmutableError
  ) {
    return buildErrorException(403, "FORBIDDEN", error.message, correlationId);
  }
  if (
    error instanceof RoleNotFoundError ||
    error instanceof AssignmentNotFoundError ||
    error instanceof UserNotFoundError
  ) {
    return buildErrorException(404, "NOT_FOUND", error.message, correlationId);
  }
  if (
    error instanceof EventReadOnlyError ||
    error instanceof RoleAlreadyExistsError ||
    error instanceof AssignmentAlreadyExistsError
  ) {
    return buildErrorException(409, "CONFLICT", error.message, correlationId);
  }
  if (
    error instanceof RoleVersionConflictError ||
    error instanceof AssignmentVersionConflictError
  ) {
    return buildErrorException(409, "VERSION_CONFLICT", error.message, correlationId);
  }
  if (error instanceof InvalidPermissionScopeError || error instanceof TargetUserInactiveError) {
    return buildErrorException(422, "VALIDATION_ERROR", error.message, correlationId);
  }
  return buildErrorException(503, "SERVICE_UNAVAILABLE", "Service unavailable", correlationId);
}

/**
 * Role, permission catalogue, and platform-role assignment endpoints enforcing delegation ceilings.
 */
@Controller()
export class RolesController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(RbacService) private readonly rbac: RbacService,
  ) {}

  @Get("permissions")
  @Header("cache-control", "no-store")
  async listPermissions(
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    try {
      const permissions = await this.rbac.listPermissions(actorId);
      return { data: permissions, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Get("roles")
  @Header("cache-control", "no-store")
  async listRoles(
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    try {
      const roles = await this.rbac.listRoles(actorId);
      return { data: roles, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Post("roles")
  @Header("cache-control", "no-store")
  async createRole(
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    const parsed = createRoleSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(422, "VALIDATION_ERROR", "Invalid role payload", correlationId);
    }
    try {
      const role = await this.rbac.createRole(actorId, parsed.data, correlationId);
      return { data: role, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Get("roles/:roleId")
  @Header("cache-control", "no-store")
  async getRole(
    @Param("roleId") roleId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(roleId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid role ID", correlationId);
    }
    try {
      const role = await this.rbac.getRoleById(actorId, roleId);
      return { data: role, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Patch("roles/:roleId")
  @Header("cache-control", "no-store")
  async updateRole(
    @Param("roleId") roleId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(roleId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid role ID", correlationId);
    }
    const parsed = updateRoleSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid role update payload",
        correlationId,
      );
    }
    try {
      const updated = await this.rbac.updateRole(actorId, roleId, parsed.data, correlationId);
      return { data: updated, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Put("roles/:roleId/permissions")
  @Header("cache-control", "no-store")
  async setRolePermissions(
    @Param("roleId") roleId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(roleId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid role ID", correlationId);
    }
    const parsed = setRolePermissionsSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid role permissions payload",
        correlationId,
      );
    }
    try {
      const updated = await this.rbac.setRolePermissions(
        actorId,
        roleId,
        parsed.data,
        correlationId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Post("users/:userId/platform-roles")
  @Header("cache-control", "no-store")
  async assignPlatformRole(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }
    const parsed = assignPlatformRoleSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid platform role payload",
        correlationId,
      );
    }
    try {
      const assigned = await this.rbac.assignPlatformRole(
        actorId,
        userId,
        parsed.data.roleId,
        correlationId,
      );
      return { data: assigned, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Delete("users/:userId/platform-roles/:roleId")
  @HttpCode(200)
  @Header("cache-control", "no-store")
  async revokePlatformRole(
    @Param("userId") userId: string,
    @Param("roleId") roleId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(roleId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid identifier", correlationId);
    }
    try {
      await this.rbac.revokePlatformRole(actorId, userId, roleId, correlationId);
      return { data: { revoked: true }, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }
}

/**
 * Delegated event assignment endpoints scoped to `/events/:eventId/assignments`.
 */
@Controller("events/:eventId/assignments")
export class EventAssignmentsController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(RbacService) private readonly rbac: RbacService,
  ) {}

  @Get("collectors")
  @Header("cache-control", "no-store")
  async eligibleCollectors(
    @Param("eventId") eventId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }
    try {
      const items = await this.rbac.eligibleCollectors(actorId, eventId, correlationId);
      return { data: items, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Get()
  @Header("cache-control", "no-store")
  async listAssignments(
    @Param("eventId") eventId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }
    try {
      const items = await this.rbac.listEventAssignments(actorId, eventId, correlationId);
      return { data: items, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Post()
  @Header("cache-control", "no-store")
  async createAssignment(
    @Param("eventId") eventId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }
    const parsed = createEventAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid assignment payload",
        correlationId,
      );
    }
    try {
      const created = await this.rbac.createEventAssignment(
        actorId,
        eventId,
        parsed.data,
        correlationId,
      );
      return { data: created, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Patch(":assignmentId")
  @Header("cache-control", "no-store")
  async updateAssignment(
    @Param("eventId") eventId: string,
    @Param("assignmentId") assignmentId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(eventId) || !UUID_REGEX.test(assignmentId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid identifier", correlationId);
    }
    const parsed = updateEventAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid assignment update payload",
        correlationId,
      );
    }
    try {
      const updated = await this.rbac.updateEventAssignment(
        actorId,
        eventId,
        assignmentId,
        parsed.data,
        correlationId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }

  @Delete(":assignmentId")
  @HttpCode(200)
  @Header("cache-control", "no-store")
  async revokeAssignment(
    @Param("eventId") eventId: string,
    @Param("assignmentId") assignmentId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actorId = requireAuthenticatedActorId(
      this.env,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(eventId) || !UUID_REGEX.test(assignmentId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid identifier", correlationId);
    }
    const parsed = revokeEventAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid assignment revocation payload",
        correlationId,
      );
    }
    try {
      const revoked = await this.rbac.revokeEventAssignment(
        actorId,
        eventId,
        assignmentId,
        parsed.data,
        correlationId,
      );
      return { data: revoked, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }
}

/**
 * Hidden internal endpoints for service-to-service permission resolution and event owner bootstrapping.
 */
@Controller("internal")
export class InternalRbacController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(RbacService) private readonly rbac: RbacService,
  ) {}

  @Get("users/:userId/readable-events")
  @Header("cache-control", "no-store")
  async readableEvents(
    @Param("userId") userId: string,
    @Headers("authorization") auth: string,
    @Headers("x-correlation-id") correlationHeader: string,
    @Query("after") after?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    if (!verifyInternalServiceBearer(auth, this.env.INTERNAL_SERVICE_TOKEN))
      throw buildErrorException(404, "NOT_FOUND", "Resource not found", correlationId);
    if (
      !UUID_REGEX.test(userId) ||
      (after !== undefined && (typeof after !== "string" || !UUID_REGEX.test(after)))
    )
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid identifier", correlationId);
    const ids = await this.rbac.readableEventIds(userId, after);
    return { data: { userId, ids: ids.slice(0, 100), hasMore: ids.length > 100 }, correlationId };
  }

  @Get("users/:userId/permissions")
  @Header("cache-control", "no-store")
  async getEffectivePermissions(
    @Param("userId") userId: string,
    @Query("eventId") eventId?: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    if (!verifyInternalServiceBearer(authorizationHeader, this.env.INTERNAL_SERVICE_TOKEN)) {
      throw buildErrorException(404, "NOT_FOUND", "Resource not found", correlationId);
    }
    if (!UUID_REGEX.test(userId) || (eventId !== undefined && !UUID_REGEX.test(eventId))) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid identifier", correlationId);
    }

    const snapshot = await this.rbac.getEffectivePermissions(userId, eventId);
    if (!snapshot) {
      throw buildErrorException(404, "NOT_FOUND", "User not found", correlationId);
    }
    return { data: snapshot, correlationId };
  }

  @Post("events/:eventId/owner-assignment")
  @Header("cache-control", "no-store")
  async bootstrapOwnerAssignment(
    @Param("eventId") eventId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    if (!verifyInternalServiceBearer(authorizationHeader, this.env.INTERNAL_SERVICE_TOKEN)) {
      throw buildErrorException(404, "NOT_FOUND", "Resource not found", correlationId);
    }
    if (!UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }
    const parsed = bootstrapOwnerAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid owner assignment payload",
        correlationId,
      );
    }

    try {
      const assignment = await this.rbac.bootstrapEventOwnerAssignment(
        eventId,
        parsed.data.ownerUserId,
        parsed.data.actorUserId ?? null,
        correlationId,
      );
      return { data: assignment, correlationId };
    } catch (error) {
      throw mapRbacError(error, correlationId);
    }
  }
}
