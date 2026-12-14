import { z } from "zod";

export const ROLE_SCOPES = ["PLATFORM", "EVENT"] as const;
export type RoleScope = (typeof ROLE_SCOPES)[number];

export const EVENT_ASSIGNMENT_STATUSES = ["ACTIVE", "REVOKED"] as const;
export type EventAssignmentStatus = (typeof EVENT_ASSIGNMENT_STATUSES)[number];

export interface PermissionRecord {
  readonly id: string;
  readonly code: string;
  readonly scope: RoleScope;
  readonly description: string;
  readonly createdAt: Date;
}

export interface RoleRecord {
  readonly id: string;
  readonly scope: RoleScope;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly permissionCodes: readonly string[];
}

export interface PlatformRoleRecord {
  readonly id: string;
  readonly userId: string;
  readonly roleId: string;
  readonly roleName: string;
  readonly assignedById: string | null;
  readonly createdAt: Date;
}

export interface EventAssignmentRecord {
  readonly id: string;
  readonly eventId: string;
  readonly userId: string;
  readonly roleId: string;
  readonly roleName: string;
  readonly rolePermissions: readonly string[];
  readonly status: EventAssignmentStatus;
  readonly assignedById: string | null;
  readonly revokedAt: Date | null;
  readonly revocationReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EffectivePermissionsSnapshot {
  readonly userId: string;
  readonly isActive: boolean;
  readonly authzVersion: number;
  readonly platformPermissions: readonly string[];
  readonly eventRoles?: readonly string[];
  readonly eventPermissions: readonly string[];
  readonly hasEventAccess: boolean;
}

const permissionCodeSchema = z.string().trim().min(3).max(64);
const roleNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[A-Z0-9_]+$/, {
    message: "Role name must use uppercase letters, digits, or underscores",
  });

export const createRoleSchema = z
  .object({
    scope: z.enum(ROLE_SCOPES),
    name: roleNameSchema,
    description: z.string().trim().min(3).max(240),
    permissionCodes: z.array(permissionCodeSchema).max(64).default([]),
  })
  .strict();

export const updateRoleSchema = z
  .object({
    name: roleNameSchema.optional(),
    description: z.string().trim().min(3).max(240).optional(),
    expectedVersion: z.number().int().positive(),
  })
  .strict()
  .refine((val) => val.name !== undefined || val.description !== undefined, {
    message: "At least one role field must be provided",
  });

export const setRolePermissionsSchema = z
  .object({
    permissionCodes: z.array(permissionCodeSchema).max(64),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const assignPlatformRoleSchema = z
  .object({
    roleId: z.string().uuid(),
  })
  .strict();

export const createEventAssignmentSchema = z
  .object({
    userId: z.string().uuid(),
    roleId: z.string().uuid(),
  })
  .strict();

export const updateEventAssignmentSchema = z
  .object({
    roleId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const revokeEventAssignmentSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const bootstrapOwnerAssignmentSchema = z
  .object({
    ownerUserId: z.string().uuid(),
    actorUserId: z.string().uuid().optional(),
  })
  .strict();

export type CreateRoleDto = z.infer<typeof createRoleSchema>;
export type UpdateRoleDto = z.infer<typeof updateRoleSchema>;
export type SetRolePermissionsDto = z.infer<typeof setRolePermissionsSchema>;
export type CreateEventAssignmentDto = z.infer<typeof createEventAssignmentSchema>;
export type UpdateEventAssignmentDto = z.infer<typeof updateEventAssignmentSchema>;
export type RevokeEventAssignmentDto = z.infer<typeof revokeEventAssignmentSchema>;

export class RoleNotFoundError extends Error {
  readonly code = "NOT_FOUND";

  constructor() {
    super("Role not found");
    this.name = "RoleNotFoundError";
  }
}

export class RoleAlreadyExistsError extends Error {
  readonly code = "CONFLICT";

  constructor() {
    super("A role with that scope and name already exists");
    this.name = "RoleAlreadyExistsError";
  }
}

export class RoleVersionConflictError extends Error {
  readonly code = "VERSION_CONFLICT";

  constructor() {
    super("Record has changed. Reload and review.");
    this.name = "RoleVersionConflictError";
  }
}

export class SystemRoleImmutableError extends Error {
  readonly code = "FORBIDDEN";

  constructor() {
    super("Built-in system roles cannot be structurally modified");
    this.name = "SystemRoleImmutableError";
  }
}

export class InvalidPermissionScopeError extends Error {
  readonly code = "VALIDATION_ERROR";

  constructor(message = "One or more permission codes are invalid for the target role scope") {
    super(message);
    this.name = "InvalidPermissionScopeError";
  }
}

export class DelegationCeilingExceededError extends Error {
  readonly code = "FORBIDDEN";

  constructor(
    message = "Delegation ceiling exceeded: cannot grant roles or permissions outside authority",
  ) {
    super(message);
    this.name = "DelegationCeilingExceededError";
  }
}

export class EventReadOnlyError extends Error {
  constructor() {
    super("Event is read-only");
  }
}

export class AssignmentNotFoundError extends Error {
  readonly code = "NOT_FOUND";

  constructor() {
    super("Assignment not found");
    this.name = "AssignmentNotFoundError";
  }
}

export class AssignmentAlreadyExistsError extends Error {
  readonly code = "CONFLICT";

  constructor() {
    super("Active assignment already exists for this user, role, and event");
    this.name = "AssignmentAlreadyExistsError";
  }
}

export class AssignmentVersionConflictError extends Error {
  readonly code = "VERSION_CONFLICT";

  constructor() {
    super("Record has changed. Reload and review.");
    this.name = "AssignmentVersionConflictError";
  }
}

export class TargetUserInactiveError extends Error {
  readonly code = "VALIDATION_ERROR";

  constructor() {
    super("Disabled users cannot receive role assignments");
    this.name = "TargetUserInactiveError";
  }
}
