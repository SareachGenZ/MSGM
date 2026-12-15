import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AssignmentAlreadyExistsError,
  AssignmentNotFoundError,
  AssignmentVersionConflictError,
  type EffectivePermissionsSnapshot,
  type EventAssignmentRecord,
  InvalidPermissionScopeError,
  type PermissionRecord,
  type PlatformRoleRecord,
  RoleAlreadyExistsError,
  RoleNotFoundError,
  type RoleRecord,
  type RoleScope,
  RoleVersionConflictError,
  SystemRoleImmutableError,
  TargetUserInactiveError,
} from "../../domain/rbac/rbac.entity.js";
import type {
  AssignPlatformRoleInput,
  CreateRoleInput,
  RbacStorePort,
  ReplaceRolePermissionsInput,
  RevokeEventAssignmentInput,
  RevokePlatformRoleInput,
  UpdateEventAssignmentInput,
  UpdateRoleMetadataInput,
  UpsertEventAssignmentInput,
} from "../../domain/rbac/rbac-store.port.js";
import { UserNotFoundError } from "../../domain/users/user.entity.js";
import { UserPrismaService } from "./prisma.service.js";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function mapRole(row: {
  id: string;
  scope: RoleScope;
  name: string;
  description: string;
  isSystem: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  permissions: Array<{ permission: { code: string } }>;
}): RoleRecord {
  return {
    id: row.id,
    scope: row.scope,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    permissionCodes: row.permissions.map((p) => p.permission.code).sort(),
  };
}

function mapAssignment(row: {
  id: string;
  eventId: string;
  userId: string;
  roleId: string;
  status: "ACTIVE" | "REVOKED";
  assignedById: string | null;
  revokedAt: Date | null;
  revocationReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  role: {
    name: string;
    permissions: Array<{ permission: { code: string } }>;
  };
}): EventAssignmentRecord {
  return {
    id: row.id,
    eventId: row.eventId,
    userId: row.userId,
    roleId: row.roleId,
    roleName: row.role.name,
    rolePermissions: row.role.permissions.map((p) => p.permission.code).sort(),
    status: row.status,
    assignedById: row.assignedById,
    revokedAt: row.revokedAt,
    revocationReason: row.revocationReason,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * PostgreSQL/Prisma implementation of role/permission catalogue and delegated assignments.
 */
@Injectable()
export class PrismaRbacStore implements RbacStorePort {
  constructor(@Inject(UserPrismaService) private readonly prisma: UserPrismaService) {}

  async listPermissions(): Promise<readonly PermissionRecord[]> {
    return this.prisma.getClient().permission.findMany({
      orderBy: [{ scope: "asc" }, { code: "asc" }],
    });
  }

  async listRoles(): Promise<readonly RoleRecord[]> {
    const rows = await this.prisma.getClient().role.findMany({
      include: { permissions: { include: { permission: true } } },
      orderBy: [{ scope: "asc" }, { name: "asc" }],
    });
    return rows.map(mapRole);
  }

  async findRoleById(roleId: string): Promise<RoleRecord | null> {
    const row = await this.prisma.getClient().role.findUnique({
      where: { id: roleId },
      include: { permissions: { include: { permission: true } } },
    });
    return row ? mapRole(row) : null;
  }

  async findRoleByScopeName(scope: RoleScope, name: string): Promise<RoleRecord | null> {
    const row = await this.prisma.getClient().role.findUnique({
      where: { scope_name: { scope, name } },
      include: { permissions: { include: { permission: true } } },
    });
    return row ? mapRole(row) : null;
  }

  async readableEventIds(userId: string, after?: string) {
    const rows = await this.prisma.getClient().eventAssignment.groupBy({
      by: ["eventId"],
      where: {
        userId,
        user: { status: "ACTIVE" },
        status: "ACTIVE",
        eventId: after ? { gt: after } : undefined,
        role: { scope: "EVENT", permissions: { some: { permission: { code: "events.read" } } } },
      },
      orderBy: { eventId: "asc" },
      take: 101,
    });
    return rows.map((row) => row.eventId);
  }
  async getEffectivePermissions(
    userId: string,
    eventId?: string,
  ): Promise<EffectivePermissionsSnapshot | null> {
    const client = this.prisma.getClient();
    const user = await client.user.findUnique({
      where: { id: userId },
      select: { id: true, status: true, authzVersion: true },
    });
    if (!user) return null;

    if (user.status !== "ACTIVE") {
      return {
        userId: user.id,
        isActive: false,
        authzVersion: user.authzVersion,
        platformPermissions: [],
        eventPermissions: [],
        hasEventAccess: false,
      };
    }

    const platformRoles = await client.platformRole.findMany({
      where: { userId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    const platformSet = new Set<string>();
    for (const pr of platformRoles) {
      if (pr.role.scope === "PLATFORM") {
        for (const rp of pr.role.permissions) {
          platformSet.add(rp.permission.code);
        }
      }
    }

    const eventRoles: string[] = [];
    const eventSet = new Set<string>();
    let hasEventAccess = false;
    if (eventId) {
      const assignments = await client.eventAssignment.findMany({
        where: { userId, eventId, status: "ACTIVE" },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      });
      hasEventAccess = assignments.length > 0;
      for (const assignment of assignments) {
        if (assignment.role.scope === "EVENT") {
          if (assignment.role.isSystem) eventRoles.push(assignment.role.name);
          for (const rp of assignment.role.permissions) {
            eventSet.add(rp.permission.code);
          }
        }
      }
    }

    return {
      userId: user.id,
      isActive: true,
      authzVersion: user.authzVersion,
      platformPermissions: Array.from(platformSet).sort(),
      eventRoles,
      eventPermissions: Array.from(eventSet).sort(),
      hasEventAccess,
    };
  }

  async createRoleWithPermissions(input: CreateRoleInput): Promise<RoleRecord> {
    const client = this.prisma.getClient();
    const uniqueCodes = Array.from(new Set(input.permissionCodes));

    try {
      return await client.$transaction(async (tx) => {
        const matchedPerms = uniqueCodes.length
          ? await tx.permission.findMany({
              where: { code: { in: uniqueCodes }, scope: input.scope },
            })
          : [];
        if (matchedPerms.length !== uniqueCodes.length) {
          throw new InvalidPermissionScopeError();
        }

        const created = await tx.role.create({
          data: {
            id: randomUUID(),
            scope: input.scope,
            name: input.name,
            description: input.description,
            isSystem: false,
            version: 1,
            permissions: {
              create: matchedPerms.map((p) => ({
                id: randomUUID(),
                permissionId: p.id,
              })),
            },
          },
          include: { permissions: { include: { permission: true } } },
        });

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: created.id,
            aggregateVersion: created.version,
            eventType: "rbac.role_created",
            schemaVersion: 1,
            eventIdScope: null,
            correlationId: input.correlationId,
            payloadJson: {
              roleId: created.id,
              scope: created.scope,
              name: created.name,
              actorUserId: input.actorUserId,
              permissionCodes: uniqueCodes.sort(),
            },
            occurredAt: input.now,
          },
        });

        return mapRole(created);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RoleAlreadyExistsError();
      }
      throw error;
    }
  }

  async updateRoleMetadata(input: UpdateRoleMetadataInput): Promise<RoleRecord> {
    const client = this.prisma.getClient();
    try {
      return await client.$transaction(async (tx) => {
        const existing = await tx.role.findUnique({ where: { id: input.roleId } });
        if (!existing) throw new RoleNotFoundError();
        if (existing.isSystem && input.name !== undefined && input.name !== existing.name) {
          throw new SystemRoleImmutableError();
        }

        const updated = await tx.role.updateMany({
          where: { id: input.roleId, version: input.expectedVersion },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) throw new RoleVersionConflictError();

        const fresh = await tx.role.findUniqueOrThrow({
          where: { id: input.roleId },
          include: { permissions: { include: { permission: true } } },
        });

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: fresh.id,
            aggregateVersion: fresh.version,
            eventType: "rbac.role_updated",
            schemaVersion: 1,
            eventIdScope: null,
            correlationId: input.correlationId,
            payloadJson: {
              roleId: fresh.id,
              scope: fresh.scope,
              name: fresh.name,
              actorUserId: input.actorUserId,
            },
            occurredAt: input.now,
          },
        });

        return mapRole(fresh);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RoleAlreadyExistsError();
      }
      throw error;
    }
  }

  async replaceRolePermissions(input: ReplaceRolePermissionsInput): Promise<RoleRecord> {
    const client = this.prisma.getClient();
    const uniqueCodes = Array.from(new Set(input.permissionCodes));

    return client.$transaction(async (tx) => {
      const existing = await tx.role.findUnique({ where: { id: input.roleId } });
      if (!existing) throw new RoleNotFoundError();
      if (existing.isSystem) throw new SystemRoleImmutableError();

      const matchedPerms = uniqueCodes.length
        ? await tx.permission.findMany({
            where: { code: { in: uniqueCodes }, scope: existing.scope },
          })
        : [];
      if (matchedPerms.length !== uniqueCodes.length) {
        throw new InvalidPermissionScopeError();
      }

      const bumped = await tx.role.updateMany({
        where: { id: input.roleId, version: input.expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (bumped.count !== 1) throw new RoleVersionConflictError();

      await tx.rolePermission.deleteMany({ where: { roleId: input.roleId } });
      if (matchedPerms.length > 0) {
        await tx.rolePermission.createMany({
          data: matchedPerms.map((p) => ({
            id: randomUUID(),
            roleId: input.roleId,
            permissionId: p.id,
          })),
        });
      }

      const platformAssignees = await tx.platformRole.findMany({
        where: { roleId: input.roleId },
        select: { userId: true },
      });
      const eventAssignees = await tx.eventAssignment.findMany({
        where: { roleId: input.roleId, status: "ACTIVE" },
        select: { userId: true },
      });
      const affectedUsers = Array.from(
        new Set([...platformAssignees, ...eventAssignees].map((entry) => entry.userId)),
      );
      if (affectedUsers.length > 0) {
        await tx.user.updateMany({
          where: { id: { in: affectedUsers } },
          data: { authzVersion: { increment: 1 } },
        });
      }

      const fresh = await tx.role.findUniqueOrThrow({
        where: { id: input.roleId },
        include: { permissions: { include: { permission: true } } },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "rbac.role_permissions_updated",
          schemaVersion: 1,
          eventIdScope: null,
          correlationId: input.correlationId,
          payloadJson: {
            roleId: fresh.id,
            actorUserId: input.actorUserId,
            permissionCodes: uniqueCodes.sort(),
            affectedUserCount: affectedUsers.length,
          },
          occurredAt: input.now,
        },
      });

      return mapRole(fresh);
    });
  }

  async assignPlatformRole(input: AssignPlatformRoleInput): Promise<PlatformRoleRecord> {
    const client = this.prisma.getClient();
    try {
      return await client.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: input.userId } });
        if (!user) throw new UserNotFoundError();
        if (user.status === "DISABLED") throw new TargetUserInactiveError();

        const role = await tx.role.findUnique({ where: { id: input.roleId } });
        if (!role) throw new RoleNotFoundError();
        if (role.scope !== "PLATFORM") throw new InvalidPermissionScopeError();

        const created = await tx.platformRole.create({
          data: {
            id: randomUUID(),
            userId: input.userId,
            roleId: input.roleId,
            assignedById: input.actorUserId,
          },
        });

        await tx.user.update({
          where: { id: input.userId },
          data: { authzVersion: { increment: 1 } },
        });

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: input.userId,
            aggregateVersion: user.authzVersion + 1,
            eventType: "rbac.platform_role_assigned",
            schemaVersion: 1,
            eventIdScope: null,
            correlationId: input.correlationId,
            payloadJson: {
              targetUserId: input.userId,
              roleId: role.id,
              roleName: role.name,
              actorUserId: input.actorUserId,
            },
            occurredAt: input.now,
          },
        });

        return {
          id: created.id,
          userId: created.userId,
          roleId: created.roleId,
          roleName: role.name,
          assignedById: created.assignedById,
          createdAt: created.createdAt,
        };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AssignmentAlreadyExistsError();
      }
      throw error;
    }
  }

  async revokePlatformRole(input: RevokePlatformRoleInput): Promise<void> {
    const client = this.prisma.getClient();
    await client.$transaction(async (tx) => {
      const existing = await tx.platformRole.findUnique({
        where: { userId_roleId: { userId: input.userId, roleId: input.roleId } },
        include: { role: true, user: true },
      });
      if (!existing) throw new AssignmentNotFoundError();

      await tx.platformRole.delete({ where: { id: existing.id } });
      await tx.user.update({
        where: { id: input.userId },
        data: { authzVersion: { increment: 1 } },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: input.userId,
          aggregateVersion: existing.user.authzVersion + 1,
          eventType: "rbac.platform_role_revoked",
          schemaVersion: 1,
          eventIdScope: null,
          correlationId: input.correlationId,
          payloadJson: {
            targetUserId: input.userId,
            roleId: input.roleId,
            roleName: existing.role.name,
            actorUserId: input.actorUserId,
          },
          occurredAt: input.now,
        },
      });
    });
  }

  async eligibleCollectors(eventId: string) {
    return this.prisma.getClient().user.findMany({
      where: {
        status: "ACTIVE",
        eventAssignments: {
          some: {
            eventId,
            status: "ACTIVE",
            role: {
              scope: "EVENT",
              permissions: { some: { permission: { code: "gifts.submit" } } },
            },
          },
        },
      },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { id: true, displayName: true },
    });
  }
  async listEventAssignments(eventId: string): Promise<readonly EventAssignmentRecord[]> {
    const rows = await this.prisma.getClient().eventAssignment.findMany({
      where: { eventId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map(mapAssignment);
  }

  async findEventAssignmentById(
    eventId: string,
    assignmentId: string,
  ): Promise<EventAssignmentRecord | null> {
    const row = await this.prisma.getClient().eventAssignment.findFirst({
      where: { id: assignmentId, eventId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    return row ? mapAssignment(row) : null;
  }

  async createOrReactivateEventAssignment(
    input: UpsertEventAssignmentInput,
  ): Promise<EventAssignmentRecord> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      // Serialize grant and reactivation retries, including concurrent owner bootstrap.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.eventId}::uuid::text, 0))`;
      const user = await tx.user.findUnique({ where: { id: input.userId } });
      if (!user) throw new UserNotFoundError();
      if (user.status === "DISABLED") throw new TargetUserInactiveError();

      const role = await tx.role.findUnique({ where: { id: input.roleId } });
      if (!role) throw new RoleNotFoundError();
      if (role.scope !== "EVENT") {
        throw new InvalidPermissionScopeError("Only EVENT-scoped roles can be assigned to events");
      }

      const existing = await tx.eventAssignment.findUnique({
        where: {
          eventId_userId_roleId: {
            eventId: input.eventId,
            userId: input.userId,
            roleId: input.roleId,
          },
        },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      });

      if (input.bootstrapOwner) {
        if (user.status !== "ACTIVE") throw new TargetUserInactiveError();
        if (!role.isSystem || role.name !== "OWNER") throw new RoleNotFoundError();
        if (existing?.status === "ACTIVE") return mapAssignment(existing);
        // Never reclaim a revoked/reassigned role or add a different initial owner.
        if (
          existing ||
          (await tx.eventAssignment.findFirst({ where: { eventId: input.eventId } }))
        ) {
          throw new AssignmentAlreadyExistsError();
        }
      }
      let assignmentId: string;
      if (existing) {
        if (existing.status === "ACTIVE") {
          throw new AssignmentAlreadyExistsError();
        }
        const reactivated = await tx.eventAssignment.update({
          where: { id: existing.id },
          data: {
            status: "ACTIVE",
            assignedById: input.actorUserId,
            revokedAt: null,
            revocationReason: null,
            version: { increment: 1 },
          },
        });
        assignmentId = reactivated.id;
      } else {
        const created = await tx.eventAssignment.create({
          data: {
            id: randomUUID(),
            eventId: input.eventId,
            userId: input.userId,
            roleId: input.roleId,
            status: "ACTIVE",
            assignedById: input.actorUserId,
            version: 1,
          },
        });
        assignmentId = created.id;
      }

      await tx.user.update({
        where: { id: input.userId },
        data: { authzVersion: { increment: 1 } },
      });

      const fresh = await tx.eventAssignment.findUniqueOrThrow({
        where: { id: assignmentId },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "rbac.event_assignment_created",
          schemaVersion: 1,
          eventIdScope: input.eventId,
          correlationId: input.correlationId,
          payloadJson: {
            assignmentId: fresh.id,
            eventIdScope: input.eventId,
            targetUserId: input.userId,
            roleId: fresh.roleId,
            roleName: fresh.role.name,
            actorUserId: input.actorUserId,
          },
          occurredAt: input.now,
        },
      });

      return mapAssignment(fresh);
    });
  }

  async updateEventAssignment(input: UpdateEventAssignmentInput): Promise<EventAssignmentRecord> {
    const client = this.prisma.getClient();
    try {
      return await client.$transaction(async (tx) => {
        const existing = await tx.eventAssignment.findFirst({
          where: { id: input.assignmentId, eventId: input.eventId },
        });
        if (!existing || existing.status !== "ACTIVE") {
          throw new AssignmentNotFoundError();
        }

        const targetRole = await tx.role.findUnique({ where: { id: input.roleId } });
        if (!targetRole) throw new RoleNotFoundError();
        if (targetRole.scope !== "EVENT") {
          throw new InvalidPermissionScopeError();
        }

        const updated = await tx.eventAssignment.updateMany({
          where: {
            id: input.assignmentId,
            eventId: input.eventId,
            status: "ACTIVE",
            version: input.expectedVersion,
          },
          data: {
            roleId: input.roleId,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) throw new AssignmentVersionConflictError();

        await tx.user.update({
          where: { id: existing.userId },
          data: { authzVersion: { increment: 1 } },
        });

        const fresh = await tx.eventAssignment.findUniqueOrThrow({
          where: { id: input.assignmentId },
          include: { role: { include: { permissions: { include: { permission: true } } } } },
        });

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: fresh.id,
            aggregateVersion: fresh.version,
            eventType: "rbac.event_assignment_updated",
            schemaVersion: 1,
            eventIdScope: input.eventId,
            correlationId: input.correlationId,
            payloadJson: {
              assignmentId: fresh.id,
              eventIdScope: input.eventId,
              targetUserId: fresh.userId,
              roleId: fresh.roleId,
              roleName: fresh.role.name,
              actorUserId: input.actorUserId,
            },
            occurredAt: input.now,
          },
        });

        return mapAssignment(fresh);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AssignmentAlreadyExistsError();
      }
      throw error;
    }
  }

  async revokeEventAssignment(input: RevokeEventAssignmentInput): Promise<EventAssignmentRecord> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      const existing = await tx.eventAssignment.findFirst({
        where: { id: input.assignmentId, eventId: input.eventId },
      });
      if (!existing || existing.status !== "ACTIVE") {
        throw new AssignmentNotFoundError();
      }

      const updated = await tx.eventAssignment.updateMany({
        where: {
          id: input.assignmentId,
          eventId: input.eventId,
          status: "ACTIVE",
          version: input.expectedVersion,
        },
        data: {
          status: "REVOKED",
          revokedAt: input.now,
          revocationReason: input.reason,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new AssignmentVersionConflictError();

      await tx.user.update({
        where: { id: existing.userId },
        data: { authzVersion: { increment: 1 } },
      });

      const fresh = await tx.eventAssignment.findUniqueOrThrow({
        where: { id: input.assignmentId },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "rbac.event_assignment_revoked",
          schemaVersion: 1,
          eventIdScope: input.eventId,
          correlationId: input.correlationId,
          payloadJson: {
            assignmentId: fresh.id,
            eventIdScope: input.eventId,
            targetUserId: fresh.userId,
            roleId: fresh.roleId,
            roleName: fresh.role.name,
            actorUserId: input.actorUserId,
          },
          occurredAt: input.now,
        },
      });

      return mapAssignment(fresh);
    });
  }
}
