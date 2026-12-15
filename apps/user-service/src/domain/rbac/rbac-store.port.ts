import type {
  EffectivePermissionsSnapshot,
  EventAssignmentRecord,
  PermissionRecord,
  PlatformRoleRecord,
  RoleRecord,
  RoleScope,
} from "./rbac.entity.js";

export const RBAC_STORE_PORT = Symbol("RBAC_STORE_PORT");

export interface CreateRoleInput {
  readonly scope: RoleScope;
  readonly name: string;
  readonly description: string;
  readonly permissionCodes: readonly string[];
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface UpdateRoleMetadataInput {
  readonly roleId: string;
  readonly name?: string;
  readonly description?: string;
  readonly expectedVersion: number;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface ReplaceRolePermissionsInput {
  readonly roleId: string;
  readonly permissionCodes: readonly string[];
  readonly expectedVersion: number;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface AssignPlatformRoleInput {
  readonly userId: string;
  readonly roleId: string;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface RevokePlatformRoleInput {
  readonly userId: string;
  readonly roleId: string;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface UpsertEventAssignmentInput {
  readonly bootstrapOwner?: boolean;
  readonly eventId: string;
  readonly userId: string;
  readonly roleId: string;
  readonly actorUserId: string | null;
  readonly correlationId: string;
  readonly now: Date;
}

export interface UpdateEventAssignmentInput {
  readonly eventId: string;
  readonly assignmentId: string;
  readonly roleId: string;
  readonly expectedVersion: number;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface RevokeEventAssignmentInput {
  readonly eventId: string;
  readonly assignmentId: string;
  readonly expectedVersion: number;
  readonly reason: string | null;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface RbacStorePort {
  listPermissions(): Promise<readonly PermissionRecord[]>;
  listRoles(): Promise<readonly RoleRecord[]>;
  findRoleById(roleId: string): Promise<RoleRecord | null>;
  findRoleByScopeName(scope: RoleScope, name: string): Promise<RoleRecord | null>;
  readableEventIds(userId: string, after?: string): Promise<string[]>;
  getEffectivePermissions(
    userId: string,
    eventId?: string,
  ): Promise<EffectivePermissionsSnapshot | null>;
  createRoleWithPermissions(input: CreateRoleInput): Promise<RoleRecord>;
  updateRoleMetadata(input: UpdateRoleMetadataInput): Promise<RoleRecord>;
  replaceRolePermissions(input: ReplaceRolePermissionsInput): Promise<RoleRecord>;
  assignPlatformRole(input: AssignPlatformRoleInput): Promise<PlatformRoleRecord>;
  revokePlatformRole(input: RevokePlatformRoleInput): Promise<void>;
  eligibleCollectors(eventId: string): Promise<{ id: string; displayName: string }[]>;
  listEventAssignments(eventId: string): Promise<readonly EventAssignmentRecord[]>;
  findEventAssignmentById(
    eventId: string,
    assignmentId: string,
  ): Promise<EventAssignmentRecord | null>;
  createOrReactivateEventAssignment(
    input: UpsertEventAssignmentInput,
  ): Promise<EventAssignmentRecord>;
  updateEventAssignment(input: UpdateEventAssignmentInput): Promise<EventAssignmentRecord>;
  revokeEventAssignment(input: RevokeEventAssignmentInput): Promise<EventAssignmentRecord>;
}
