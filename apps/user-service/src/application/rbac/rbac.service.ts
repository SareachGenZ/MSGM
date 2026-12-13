import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AssignmentNotFoundError,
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

  constructor(@Inject(RBAC_STORE_PORT) private readonly store: RbacStorePort) {}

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
      dto.scope === "PLATFORM" &&
      !isSubsetOf(dto.permissionCodes, snapshot.platformPermissions)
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

  async listEventAssignments(
    actorUserId: string,
    eventId: string,
  ): Promise<readonly EventAssignmentRecord[]> {
    await this.requireEventPermission(actorUserId, eventId, "staff.manage");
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
    if (!isSubsetOf(targetRole.permissionCodes, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }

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

    const nextRole = await this.store.findRoleById(dto.roleId);
    if (!nextRole) throw new RoleNotFoundError();
    if (nextRole.scope !== "EVENT") {
      throw new DelegationCeilingExceededError("Platform roles cannot be assigned at event scope");
    }
    if (!isSubsetOf(nextRole.permissionCodes, actorSnapshot.eventPermissions)) {
      throw new DelegationCeilingExceededError();
    }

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
    if (existing.userId === actorUserId && existing.rolePermissions.includes("staff.manage")) {
      throw new DelegationCeilingExceededError(
        "Cannot revoke your own event staff management assignment",
      );
    }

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
