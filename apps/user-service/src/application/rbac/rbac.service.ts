import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AssignmentNotFoundError,
  AssignmentVersionConflictError,
  type CreateEventAssignmentDto,
  type CreateRoleDto,
  DelegationCeilingExceededError,
  type EffectivePermissionsSnapshot,
  type EventAssignmentRecord,
  InvalidPermissionScopeError,
  type PermissionRecord,
  type PlatformRoleRecord,
  type RevokeEventAssignmentDto,
  RoleNotFoundError,
  type RoleRecord,
  type SetRolePermissionsDto,
  SystemRoleImmutableError,
  type UpdateEventAssignmentDto,
  type UpdateRoleDto,
} from "../../domain/rbac/rbac.entity.js";
import { RBAC_STORE_PORT, type RbacStorePort } from "../../domain/rbac/rbac-store.port.js";

export const EVENT_STATE = Symbol("EVENT_STATE");
interface EventState {
  check(eventId: string, write: boolean, correlationId: string): Promise<void>;
}

function requireStaffRole(roleName: string) {
  if (roleName === "OWNER")
    throw new DelegationCeilingExceededError(
      "Ownership cannot be changed through staff assignments",
    );
}

function isSubsetOf(candidate: readonly string[], ceiling: readonly string[]): boolean {
  const allowed = new Set(ceiling);
  return candidate.every((perm) => allowed.has(perm));
}

/**
 * Coordinates RBAC catalogue management, delegated event assignments,
 * delegation ceiling anti-escalation checks, and audit outbox emission.
 */
@Injectable()
export class RbacService {
  private readonly logger = new Logger(RbacService.name);

  constructor(
    @Inject(RBAC_STORE_PORT) private readonly store: RbacStorePort,
    @Inject(EVENT_STATE) private readonly eventState: EventState,
  ) {}

  readableEventIds(userId: string, after?: string) {
    return this.store.readableEventIds(userId, after);
  }
  async getEffectivePermissions(
    userId: string,
    eventId?: string,
  ): Promise<EffectivePermissionsSnapshot | null> {
    return this.store.getEffectivePermissions(userId, eventId);
  }

  async listPermissions(actorUserId: string): Promise<readonly PermissionRecord[]> {
    await this.requirePlatformPermission(actorUserId, "roles.read");
    return this.store.listPermissions();
  }

  async listRoles(actorUserId: string): Promise<readonly RoleRecord[]> {
    await this.requirePlatformPermission(actorUserId, "roles.read");
    return this.store.listRoles();
  }

  async getRoleById(actorUserId: string, roleId: string): Promise<RoleRecord> {
    await this.requirePlatformPermission(actorUserId, "roles.read");
    const role = await this.store.findRoleById(roleId);
    if (!role) throw new RoleNotFoundError();
    return role;
  }

  async createRole(
    actorUserId: string,
    dto: CreateRoleDto,
    correlationId: string = randomUUID(),
  ): Promise<RoleRecord> {
    const snapshot = await this.requirePlatformPermission(actorUserId, "roles.manage");

    if (
      dto.permissionCodes.includes("gifts.history") ||
      (dto.scope === "PLATFORM" && !isSubsetOf(dto.permissionCodes, snapshot.platformPermissions))
    ) {
      throw new DelegationCeilingExceededError();
    }

    const created = await this.store.createRoleWithPermissions({
      scope: dto.scope,
      name: dto.name,
      description: dto.description,
      permissionCodes: dto.permissionCodes,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Created custom role ${JSON.stringify({
        roleId: created.id,
        scope: created.scope,
        actorUserId,
        correlationId,
      })}`,
    );
    return created;
  }

  async updateRole(
    actorUserId: string,
    roleId: string,
    dto: UpdateRoleDto,
    correlationId: string = randomUUID(),
  ): Promise<RoleRecord> {
    const snapshot = await this.requirePlatformPermission(actorUserId, "roles.manage");
    const existing = await this.store.findRoleById(roleId);
    if (!existing) throw new RoleNotFoundError();
    if (existing.isSystem) throw new SystemRoleImmutableError();
    if (
      existing.scope === "PLATFORM" &&
      !isSubsetOf(existing.permissionCodes, snapshot.platformPermissions)
    ) {
      throw new DelegationCeilingExceededError();
    }

    return this.store.updateRoleMetadata({
      roleId,
      name: dto.name,
      description: dto.description,
      expectedVersion: dto.expectedVersion,
      actorUserId,
      correlationId,
      now: new Date(),
    });
  }

  async setRolePermissions(
    actorUserId: string,
    roleId: string,
    dto: SetRolePermissionsDto,
    correlationId: string = randomUUID(),
  ): Promise<RoleRecord> {
    const snapshot = await this.requirePlatformPermission(actorUserId, "roles.manage");
    const existing = await this.store.findRoleById(roleId);
    if (!existing) throw new RoleNotFoundError();
    if (existing.isSystem) throw new SystemRoleImmutableError();
    if (dto.permissionCodes.includes("gifts.history")) throw new DelegationCeilingExceededError();

    if (existing.scope === "PLATFORM") {
      if (
        !isSubsetOf(existing.permissionCodes, snapshot.platformPermissions) ||
        !isSubsetOf(dto.permissionCodes, snapshot.platformPermissions)
      ) {
        throw new DelegationCeilingExceededError();
      }
    }

    const updated = await this.store.replaceRolePermissions({
      roleId,
      permissionCodes: dto.permissionCodes,
      expectedVersion: dto.expectedVersion,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Updated role permissions ${JSON.stringify({
        roleId: updated.id,
        version: updated.version,
        actorUserId,
        correlationId,
      })}`,
    );
    return updated;
  }

  async assignPlatformRole(
    actorUserId: string,
    targetUserId: string,
    roleId: string,
    correlationId: string = randomUUID(),
  ): Promise<PlatformRoleRecord> {
    const snapshot = await this.requirePlatformPermission(actorUserId, "roles.manage");
    const role = await this.store.findRoleById(roleId);
    if (!role) throw new RoleNotFoundError();
    if (role.scope !== "PLATFORM") {
      throw new InvalidPermissionScopeError("Expected a PLATFORM-scoped role");
    }
    if (!isSubsetOf(role.permissionCodes, snapshot.platformPermissions)) {
      throw new DelegationCeilingExceededError();
    }

    const assigned = await this.store.assignPlatformRole({
      userId: targetUserId,
      roleId,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Assigned platform role ${JSON.stringify({
        targetUserId,
        roleId,
        actorUserId,
        correlationId,
      })}`,
    );
    return assigned;
  }

  async revokePlatformRole(
    actorUserId: string,
    targetUserId: string,
    roleId: string,
    correlationId: string = randomUUID(),
  ): Promise<void> {
    const snapshot = await this.requirePlatformPermission(actorUserId, "roles.manage");
    const role = await this.store.findRoleById(roleId);
    if (!role) throw new RoleNotFoundError();
    if (role.scope !== "PLATFORM") {
      throw new InvalidPermissionScopeError("Expected a PLATFORM-scoped role");
    }
    if (!isSubsetOf(role.permissionCodes, snapshot.platformPermissions)) {
      throw new DelegationCeilingExceededError();
    }
    if (actorUserId === targetUserId && role.permissionCodes.includes("roles.manage")) {
      throw new DelegationCeilingExceededError(
        "Cannot revoke your own platform role management capability",
      );
    }

    await this.store.revokePlatformRole({
      userId: targetUserId,
      roleId,
      actorUserId,
      correlationId,
      now: new Date(),
    });
  }

  async eligibleCollectors(actorId: string, eventId: string, correlationId: string) {
    await this.requireEventPermission(actorId, eventId, "collection.assign");
    await this.eventState.check(eventId, false, correlationId);
    return { eventId, staff: await this.store.eligibleCollectors(eventId) };
  }
  async listEventAssignments(
    actorUserId: string,
    eventId: string,
    correlationId: string = randomUUID(),
  ): Promise<readonly EventAssignmentRecord[]> {
    await this.requireEventPermission(actorUserId, eventId, "staff.manage");
    await this.eventState.check(eventId, false, correlationId);
    return this.store.listEventAssignments(eventId);
  }

  async createEventAssignment(
    actorUserId: string,
    eventId: string,
    dto: CreateEventAssignmentDto,
    correlationId: string = randomUUID(),
  ): Promise<EventAssignmentRecord> {
    const actorSnapshot = await this.requireEventPermission(actorUserId, eventId, "staff.manage");
    const targetRole = await this.store.findRoleById(dto.roleId);
    if (!targetRole) throw new RoleNotFoundError();
    if (targetRole.scope !== "EVENT") {
      throw new DelegationCeilingExceededError("Platform roles cannot be assigned at event scope");
    }
    requireStaffRole(targetRole.name);
    if (!isSubsetOf(targetRole.permissionCodes, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }

    await this.eventState.check(eventId, true, correlationId);
    const created = await this.store.createOrReactivateEventAssignment({
      eventId,
      userId: dto.userId,
      roleId: dto.roleId,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Created event assignment ${JSON.stringify({
        assignmentId: created.id,
        eventId,
        targetUserId: dto.userId,
        roleId: dto.roleId,
        actorUserId,
        correlationId,
      })}`,
    );
    return created;
  }

  async updateEventAssignment(
    actorUserId: string,
    eventId: string,
    assignmentId: string,
    dto: UpdateEventAssignmentDto,
    correlationId: string = randomUUID(),
  ): Promise<EventAssignmentRecord> {
    const actorSnapshot = await this.requireEventPermission(actorUserId, eventId, "staff.manage");
    const existing = await this.store.findEventAssignmentById(eventId, assignmentId);
    if (!existing) throw new AssignmentNotFoundError();
    if (!isSubsetOf(existing.rolePermissions, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }

    requireStaffRole(existing.roleName);
    if (
      existing.userId.toLowerCase() === actorUserId.toLowerCase() &&
      existing.rolePermissions.includes("staff.manage")
    )
      throw new DelegationCeilingExceededError(
        "Cannot replace your own staff management assignment",
      );
    const nextRole = await this.store.findRoleById(dto.roleId);
    if (!nextRole) throw new RoleNotFoundError();
    if (nextRole.scope !== "EVENT") {
      throw new DelegationCeilingExceededError("Platform roles cannot be assigned at event scope");
    }
    requireStaffRole(nextRole.name);
    if (!isSubsetOf(nextRole.permissionCodes, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }

    if (existing.version !== dto.expectedVersion) throw new AssignmentVersionConflictError();
    await this.eventState.check(eventId, true, correlationId);
    return this.store.updateEventAssignment({
      eventId,
      assignmentId,
      roleId: dto.roleId,
      expectedVersion: dto.expectedVersion,
      actorUserId,
      correlationId,
      now: new Date(),
    });
  }

  async revokeEventAssignment(
    actorUserId: string,
    eventId: string,
    assignmentId: string,
    dto: RevokeEventAssignmentDto,
    correlationId: string = randomUUID(),
  ): Promise<EventAssignmentRecord> {
    const actorSnapshot = await this.requireEventPermission(actorUserId, eventId, "staff.manage");
    const existing = await this.store.findEventAssignmentById(eventId, assignmentId);
    if (!existing) throw new AssignmentNotFoundError();
    if (!isSubsetOf(existing.rolePermissions, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }
    requireStaffRole(existing.roleName);
    if (
      existing.userId.toLowerCase() === actorUserId.toLowerCase() &&
      existing.rolePermissions.includes("staff.manage")
    ) {
      throw new DelegationCeilingExceededError(
        "Cannot revoke your own event staff management assignment",
      );
    }

    if (existing.version !== dto.expectedVersion) throw new AssignmentVersionConflictError();
    await this.eventState.check(eventId, true, correlationId);
    return this.store.revokeEventAssignment({
      eventId,
      assignmentId,
      expectedVersion: dto.expectedVersion,
      reason: dto.reason ?? null,
      actorUserId,
      correlationId,
      now: new Date(),
    });
  }

  /**
   * Provisions the authoritative OWNER assignment for a newly created wedding event
   * via trusted internal service call before exposing the event to the owner.
   */
  async bootstrapEventOwnerAssignment(
    eventId: string,
    ownerUserId: string,
    actorUserId: string | null = null,
    correlationId: string = randomUUID(),
  ): Promise<EventAssignmentRecord> {
    const ownerRole = await this.store.findRoleByScopeName("EVENT", "OWNER");
    if (!ownerRole) throw new RoleNotFoundError();
    return this.store.createOrReactivateEventAssignment({
      bootstrapOwner: true,
      eventId,
      userId: ownerUserId,
      roleId: ownerRole.id,
      actorUserId,
      correlationId,
      now: new Date(),
    });
  }

  private async requirePlatformPermission(
    actorUserId: string,
    permissionCode: string,
  ): Promise<EffectivePermissionsSnapshot> {
    const snapshot = await this.store.getEffectivePermissions(actorUserId);
    if (!snapshot || !snapshot.isActive) {
      throw new DelegationCeilingExceededError("Authenticated actor is inactive or unknown");
    }
    if (!snapshot.platformPermissions.includes(permissionCode)) {
      throw new DelegationCeilingExceededError(`Missing required permission: ${permissionCode}`);
    }
    return snapshot;
  }

  private async requireEventPermission(
    actorUserId: string,
    eventId: string,
    permissionCode: string,
  ): Promise<EffectivePermissionsSnapshot> {
    const snapshot = await this.store.getEffectivePermissions(actorUserId, eventId);
    if (!snapshot || !snapshot.isActive || !snapshot.hasEventAccess) {
      throw new DelegationCeilingExceededError("No active assignment for the target event");
    }
    if (!snapshot.eventPermissions.includes(permissionCode)) {
      throw new DelegationCeilingExceededError(
        `Missing required event permission: ${permissionCode}`,
      );
    }
    return snapshot;
  }
}
