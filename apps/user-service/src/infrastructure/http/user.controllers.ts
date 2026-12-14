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
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { randomUUID } from "node:crypto";
import { RbacService } from "../../application/rbac/rbac.service.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
import {
  activateUserSchema,
  createUserSchema,
  deactivateUserSchema,
  listUsersQuerySchema,
  SelfDeactivationForbiddenError,
  updatePreferencesSchema,
  updateProfileSchema,
  UserAlreadyExistsError,
  UserDisabledError,
  UserNotFoundError,
  UserVersionConflictError,
} from "../../domain/users/user.entity.js";
import { UserManagementService } from "../../application/users/user-management.service.js";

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

function requireInternalServiceBearer(
  env: ServiceEnv,
  authorizationHeader: string | undefined,
  correlationId: string,
  concealAsNotFound = false,
): void {
  if (!verifyInternalServiceBearer(authorizationHeader, env.INTERNAL_SERVICE_TOKEN)) {
    if (concealAsNotFound) {
      throw buildErrorException(404, "NOT_FOUND", "Resource not found", correlationId);
    }
    throw buildErrorException(401, "UNAUTHENTICATED", "Authentication required", correlationId);
  }
}

function requireActorContext(
  env: ServiceEnv,
  authorizationHeader: string | undefined,
  actorIdHeader: string | undefined,
  correlationId: string,
): { readonly userId: string } {
  requireInternalServiceBearer(env, authorizationHeader, correlationId, false);
  const actorId = typeof actorIdHeader === "string" ? actorIdHeader.trim() : "";
  if (!UUID_REGEX.test(actorId)) {
    throw buildErrorException(
      401,
      "UNAUTHENTICATED",
      "Authenticated actor required",
      correlationId,
    );
  }
  return { userId: actorId };
}

async function requireUsersManagePermission(
  env: ServiceEnv,
  rbac: RbacService,
  authorizationHeader: string | undefined,
  actorIdHeader: string | undefined,
  correlationId: string,
): Promise<{ readonly userId: string }> {
  const actor = requireActorContext(env, authorizationHeader, actorIdHeader, correlationId);
  const snapshot = await rbac.getEffectivePermissions(actor.userId);
  if (!snapshot || !snapshot.isActive) {
    throw buildErrorException(
      401,
      "UNAUTHENTICATED",
      "Account is inactive or unknown",
      correlationId,
    );
  }
  if (!snapshot.platformPermissions.includes("users.manage")) {
    throw buildErrorException(403, "FORBIDDEN", "Insufficient permissions", correlationId);
  }
  return actor;
}

function mapDomainError(error: unknown, correlationId: string): HttpException {
  if (error instanceof UserAlreadyExistsError) {
    return buildErrorException(409, "CONFLICT", error.message, correlationId);
  }
  if (error instanceof UserVersionConflictError) {
    return buildErrorException(409, "VERSION_CONFLICT", error.message, correlationId);
  }
  if (error instanceof UserNotFoundError) {
    return buildErrorException(404, "NOT_FOUND", error.message, correlationId);
  }
  if (error instanceof UserDisabledError) {
    return buildErrorException(401, "UNAUTHENTICATED", error.message, correlationId);
  }
  if (error instanceof SelfDeactivationForbiddenError) {
    return buildErrorException(422, "VALIDATION_ERROR", error.message, correlationId);
  }
  return buildErrorException(503, "SERVICE_UNAVAILABLE", "Service unavailable", correlationId);
}

/**
 * Self profile and preferences endpoints scoped strictly to the authenticated principal.
 */
@Controller("me")
export class MeController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(UserManagementService) private readonly users: UserManagementService,
    @Inject(RbacService) private readonly rbac: RbacService,
  ) {}

  @Get()
  @Header("cache-control", "no-store")
  async getMe(
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = requireActorContext(this.env, authorizationHeader, actorIdHeader, correlationId);

    try {
      const profile = await this.users.getSelfProfile(actor.userId);
      return { data: profile, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Patch()
  @Header("cache-control", "no-store")
  async updateMe(
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = requireActorContext(this.env, authorizationHeader, actorIdHeader, correlationId);
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid profile update payload",
        correlationId,
      );
    }

    try {
      const updated = await this.users.updateSelfProfile(actor.userId, parsed.data, correlationId);
      return { data: updated, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Get("preferences")
  @Header("cache-control", "no-store")
  async getPreferences(
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = requireActorContext(this.env, authorizationHeader, actorIdHeader, correlationId);

    try {
      const preferences = await this.users.getSelfPreferences(actor.userId);
      return { data: preferences, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Get("permissions")
  @Header("cache-control", "no-store")
  async getMyPermissions(
    @Query("eventId") eventId?: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = requireActorContext(this.env, authorizationHeader, actorIdHeader, correlationId);
    if (eventId !== undefined && !UUID_REGEX.test(eventId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid event ID", correlationId);
    }

    const snapshot = await this.rbac.getEffectivePermissions(actor.userId, eventId);
    if (!snapshot || !snapshot.isActive) {
      throw buildErrorException(
        401,
        "UNAUTHENTICATED",
        "Account is inactive or unknown",
        correlationId,
      );
    }

    return {
      data: {
        userId: snapshot.userId,
        authzVersion: snapshot.authzVersion,
        platformPermissions: snapshot.platformPermissions,
        ...(eventId !== undefined
          ? {
              eventId: eventId.toLowerCase(),
              eventPermissions: snapshot.eventPermissions,
              hasEventAccess: snapshot.hasEventAccess,
            }
          : {}),
      },
      correlationId,
    };
  }

  @Patch("preferences")
  @Header("cache-control", "no-store")
  async updatePreferences(
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = requireActorContext(this.env, authorizationHeader, actorIdHeader, correlationId);
    const parsed = updatePreferencesSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid preferences update payload",
        correlationId,
      );
    }

    try {
      const updated = await this.users.updateSelfPreferences(
        actor.userId,
        parsed.data,
        correlationId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }
}

/**
 * Administrative user management routes requiring explicit `users.manage` permission.
 */
@Controller("users")
export class UsersController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(UserManagementService) private readonly users: UserManagementService,
    @Inject(RbacService) private readonly rbac: RbacService,
  ) {}

  @Get()
  @Header("cache-control", "no-store")
  async listUsers(
    @Query() query: Record<string, unknown>,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    const parsed = listUsersQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid query parameters", correlationId);
    }

    const page = await this.users.listUsers(parsed.data);
    return {
      data: page.items,
      meta: {
        nextCursor: page.nextCursor ? JSON.stringify(page.nextCursor) : null,
        hasMore: page.hasMore,
      },
      correlationId,
    };
  }

  @Post()
  @Header("cache-control", "no-store")
  async createUser(
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(422, "VALIDATION_ERROR", "Invalid user payload", correlationId);
    }

    try {
      const created = await this.users.createUser(parsed.data, correlationId, actor.userId);
      return { data: created, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Get(":userId")
  @Header("cache-control", "no-store")
  async getUser(
    @Param("userId") userId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }

    try {
      const found = await this.users.getUserById(userId);
      return { data: found, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Patch(":userId")
  @Header("cache-control", "no-store")
  async updateUser(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid profile update payload",
        correlationId,
      );
    }

    try {
      const updated = await this.users.updateUserProfile(
        userId,
        parsed.data,
        correlationId,
        actor.userId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Post(":userId/activate")
  @HttpCode(200)
  @Header("cache-control", "no-store")
  async activateUser(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }
    const parsed = activateUserSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid activation payload",
        correlationId,
      );
    }

    try {
      const updated = await this.users.activateUser(
        userId,
        parsed.data.expectedVersion,
        correlationId,
        actor.userId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }

  @Post(":userId/deactivate")
  @HttpCode(200)
  @Header("cache-control", "no-store")
  async deactivateUser(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-actor-id") actorIdHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    const actor = await requireUsersManagePermission(
      this.env,
      this.rbac,
      authorizationHeader,
      actorIdHeader,
      correlationId,
    );
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }
    const parsed = deactivateUserSchema.safeParse(body);
    if (!parsed.success) {
      throw buildErrorException(
        422,
        "VALIDATION_ERROR",
        "Invalid deactivation payload",
        correlationId,
      );
    }

    try {
      const updated = await this.users.deactivateUser(
        userId,
        actor.userId,
        parsed.data.expectedVersion,
        parsed.data.reason,
        correlationId,
      );
      return { data: updated, correlationId };
    } catch (error) {
      throw mapDomainError(error, correlationId);
    }
  }
}

/**
 * Private service-to-service identity and authzVersion snapshot endpoints.
 * Hidden behind fail-closed timing-safe bearer validation.
 */
@Controller("internal/users")
export class InternalUsersController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(UserManagementService) private readonly users: UserManagementService,
  ) {}

  @Get("by-email")
  @Header("cache-control", "no-store")
  async lookupByEmail(
    @Query("email") email?: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    requireInternalServiceBearer(this.env, authorizationHeader, correlationId, true);
    if (typeof email !== "string" || email.trim().length === 0 || email.length > 320) {
      throw buildErrorException(
        400,
        "VALIDATION_ERROR",
        "Valid email query required",
        correlationId,
      );
    }

    const found = await this.users.lookupAuthzByEmail(email);
    if (!found) {
      throw buildErrorException(404, "NOT_FOUND", "User not found", correlationId);
    }
    return { data: found, correlationId };
  }

  @Get(":userId/authz")
  @Header("cache-control", "no-store")
  async lookupByUserId(
    @Param("userId") userId: string,
    @Headers("authorization") authorizationHeader?: string,
    @Headers("x-correlation-id") correlationHeader?: string,
  ) {
    const correlationId = resolveCorrelationId(correlationHeader);
    requireInternalServiceBearer(this.env, authorizationHeader, correlationId, true);
    if (!UUID_REGEX.test(userId)) {
      throw buildErrorException(400, "VALIDATION_ERROR", "Invalid user ID", correlationId);
    }

    const found = await this.users.lookupAuthzByUserId(userId);
    if (!found) {
      throw buildErrorException(404, "NOT_FOUND", "User not found", correlationId);
    }
    return { data: found, correlationId };
  }
}
