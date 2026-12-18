import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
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
import {
  type AssignPlatformRoleInput,
  type CreateRoleInput,
  RBAC_STORE_PORT,
  type RbacStorePort,
  type ReplaceRolePermissionsInput,
  type RevokeEventAssignmentInput,
  type RevokePlatformRoleInput,
  type UpdateEventAssignmentInput,
  type UpdateRoleMetadataInput,
  type UpsertEventAssignmentInput,
} from "../../domain/rbac/rbac-store.port.js";
import { UserNotFoundError } from "../../domain/users/user.entity.js";
import {
  EventAssignmentsController,
  InternalRbacController,
  RolesController,
} from "../../infrastructure/http/rbac.controllers.js";
import { RbacService } from "./rbac.service.js";

interface MemUser {
  id: string;
  status: "ACTIVE" | "DISABLED" | "INVITED";
  authzVersion: number;
}

class InMemoryRbacStore implements RbacStorePort {
  readonly users = new Map<string, MemUser>();
  readonly permissions = new Map<string, PermissionRecord>();
  readonly roles = new Map<string, RoleRecord>();
  readonly platformRoles = new Map<string, PlatformRoleRecord>();
  readonly assignments = new Map<string, EventAssignmentRecord>();
  readonly outbox: Array<{ eventType: string; aggregateId: string; correlationId: string }> = [];

  constructor() {
    const now = new Date();
    const seedPerms: Array<{ code: string; scope: RoleScope }> = [
      { code: "users.manage", scope: "PLATFORM" },
      { code: "roles.read", scope: "PLATFORM" },
      { code: "roles.manage", scope: "PLATFORM" },
      { code: "events.create", scope: "PLATFORM" },
      { code: "events.read", scope: "EVENT" },
      { code: "events.transition", scope: "EVENT" },
      { code: "staff.manage", scope: "EVENT" },
      { code: "gifts.read", scope: "EVENT" },
      { code: "gifts.history", scope: "EVENT" },
      { code: "gifts.submit", scope: "EVENT" },
      { code: "gifts.verify", scope: "EVENT" },
    ];
    for (const p of seedPerms) {
      this.permissions.set(p.code, {
        id: randomUUID(),
        code: p.code,
        scope: p.scope,
        description: p.code,
        createdAt: now,
      });
    }

    const addSysRole = (scope: RoleScope, name: string, perms: string[]) => {
      const id = randomUUID();
      this.roles.set(id, {
        id,
        scope,
        name,
        description: name,
        isSystem: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
        permissionCodes: [...perms].sort(),
      });
      return id;
    };

    addSysRole("PLATFORM", "PLATFORM_ADMIN", ["users.manage", "roles.read", "roles.manage"]);
    addSysRole("EVENT", "OWNER", [
      "events.read",
      "events.transition",
      "staff.manage",
      "gifts.read",
      "gifts.submit",
      "gifts.verify",
    ]);
    addSysRole("EVENT", "EVENT_ADMIN", [
      "events.read",
      "staff.manage",
      "gifts.read",
      "gifts.submit",
    ]);
    addSysRole("EVENT", "COLLECTOR", ["events.read", "gifts.read", "gifts.submit"]);
  }

  async listPermissions(): Promise<readonly PermissionRecord[]> {
    return Array.from(this.permissions.values());
  }

  async listRoles(): Promise<readonly RoleRecord[]> {
    return Array.from(this.roles.values());
  }

  async findRoleById(roleId: string): Promise<RoleRecord | null> {
    return this.roles.get(roleId) ?? null;
  }

  async findRoleByScopeName(scope: RoleScope, name: string): Promise<RoleRecord | null> {
    for (const role of this.roles.values()) {
      if (role.scope === scope && role.name === name) return role;
    }
    return null;
  }

  async readableEventIds(userId: string, after?: string) {
    return [
      ...new Set(
        [...this.assignments.values()]
          .filter(
            (a) =>
              a.userId === userId &&
              a.status === "ACTIVE" &&
              a.rolePermissions.includes("events.read") &&
              (!after || a.eventId > after),
          )
          .map((a) => a.eventId),
      ),
    ]
      .sort()
      .slice(0, 101);
  }
  async getEffectivePermissions(
    userId: string,
    eventId?: string,
  ): Promise<EffectivePermissionsSnapshot | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    if (user.status !== "ACTIVE") {
      return {
        userId,
        isActive: false,
        authzVersion: user.authzVersion,
        platformPermissions: [],
        eventPermissions: [],
        hasEventAccess: false,
      };
    }

    const platformSet = new Set<string>();
    for (const pr of this.platformRoles.values()) {
      if (pr.userId === userId) {
        const role = this.roles.get(pr.roleId);
        if (role && role.scope === "PLATFORM") {
          for (const code of role.permissionCodes) platformSet.add(code);
        }
      }
    }

    const eventSet = new Set<string>();
    let hasEventAccess = false;
    if (eventId) {
      for (const a of this.assignments.values()) {
        if (a.userId === userId && a.eventId === eventId && a.status === "ACTIVE") {
          hasEventAccess = true;
          const role = this.roles.get(a.roleId);
          if (role) {
            for (const code of role.permissionCodes) eventSet.add(code);
          }
        }
      }
    }

    return {
      userId,
      isActive: true,
      authzVersion: user.authzVersion,
      platformPermissions: Array.from(platformSet).sort(),
      eventPermissions: Array.from(eventSet).sort(),
      hasEventAccess,
    };
  }

  async createRoleWithPermissions(input: CreateRoleInput): Promise<RoleRecord> {
    if (await this.findRoleByScopeName(input.scope, input.name)) {
      throw new RoleAlreadyExistsError();
    }
    for (const code of input.permissionCodes) {
      const perm = this.permissions.get(code);
      if (!perm || perm.scope !== input.scope) throw new InvalidPermissionScopeError();
    }
    const role: RoleRecord = {
      id: randomUUID(),
      scope: input.scope,
      name: input.name,
      description: input.description,
      isSystem: false,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      permissionCodes: Array.from(new Set(input.permissionCodes)).sort(),
    };
    this.roles.set(role.id, role);
    this.outbox.push({
      eventType: "rbac.role_created",
      aggregateId: role.id,
      correlationId: input.correlationId,
    });
    return role;
  }

  async updateRoleMetadata(input: UpdateRoleMetadataInput): Promise<RoleRecord> {
    const existing = this.roles.get(input.roleId);
    if (!existing) throw new RoleNotFoundError();
    if (existing.isSystem) throw new SystemRoleImmutableError();
    if (existing.version !== input.expectedVersion) throw new RoleVersionConflictError();
    const updated: RoleRecord = {
      ...existing,
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.roles.set(updated.id, updated);
    this.outbox.push({
      eventType: "rbac.role_updated",
      aggregateId: updated.id,
      correlationId: input.correlationId,
    });
    return updated;
  }

  async replaceRolePermissions(input: ReplaceRolePermissionsInput): Promise<RoleRecord> {
    const existing = this.roles.get(input.roleId);
    if (!existing) throw new RoleNotFoundError();
    if (existing.isSystem) throw new SystemRoleImmutableError();
    if (existing.version !== input.expectedVersion) throw new RoleVersionConflictError();
    for (const code of input.permissionCodes) {
      const perm = this.permissions.get(code);
      if (!perm || perm.scope !== existing.scope) throw new InvalidPermissionScopeError();
    }
    const updated: RoleRecord = {
      ...existing,
      permissionCodes: Array.from(new Set(input.permissionCodes)).sort(),
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.roles.set(updated.id, updated);
    this.outbox.push({
      eventType: "rbac.role_permissions_updated",
      aggregateId: updated.id,
      correlationId: input.correlationId,
    });
    return updated;
  }

  async assignPlatformRole(input: AssignPlatformRoleInput): Promise<PlatformRoleRecord> {
    const user = this.users.get(input.userId);
    if (!user) throw new UserNotFoundError();
    if (user.status === "DISABLED") throw new TargetUserInactiveError();
    const role = this.roles.get(input.roleId);
    if (!role) throw new RoleNotFoundError();
    if (role.scope !== "PLATFORM") throw new InvalidPermissionScopeError();

    const record: PlatformRoleRecord = {
      id: randomUUID(),
      userId: input.userId,
      roleId: input.roleId,
      roleName: role.name,
      assignedById: input.actorUserId,
      createdAt: input.now,
    };
    this.platformRoles.set(record.id, record);
    user.authzVersion += 1;
    this.outbox.push({
      eventType: "rbac.platform_role_assigned",
      aggregateId: input.userId,
      correlationId: input.correlationId,
    });
    return record;
  }

  async revokePlatformRole(input: RevokePlatformRoleInput): Promise<void> {
    for (const [id, pr] of this.platformRoles.entries()) {
      if (pr.userId === input.userId && pr.roleId === input.roleId) {
        this.platformRoles.delete(id);
        const user = this.users.get(input.userId);
        if (user) user.authzVersion += 1;
        this.outbox.push({
          eventType: "rbac.platform_role_revoked",
          aggregateId: input.userId,
          correlationId: input.correlationId,
        });
        return;
      }
    }
    throw new AssignmentNotFoundError();
  }

  async eligibleCollectors(eventId: string) {
    const ids = new Set(
      (await this.listEventAssignments(eventId))
        .filter((a) => a.status === "ACTIVE" && a.rolePermissions.includes("gifts.submit"))
        .map((a) => a.userId),
    );
    return [...ids]
      .filter((id) => this.users.get(id)?.status === "ACTIVE")
      .map((id) => ({ id, displayName: id }));
  }
  async listEventAssignments(eventId: string): Promise<readonly EventAssignmentRecord[]> {
    return Array.from(this.assignments.values()).filter((a) => a.eventId === eventId);
  }

  async findEventAssignmentById(
    eventId: string,
    assignmentId: string,
  ): Promise<EventAssignmentRecord | null> {
    const a = this.assignments.get(assignmentId);
    return a && a.eventId === eventId ? a : null;
  }

  async createOrReactivateEventAssignment(
    input: UpsertEventAssignmentInput,
  ): Promise<EventAssignmentRecord> {
    const user = this.users.get(input.userId);
    if (!user) throw new UserNotFoundError();
    if (user.status === "DISABLED") throw new TargetUserInactiveError();
    const role = this.roles.get(input.roleId);
    if (!role) throw new RoleNotFoundError();
    if (role.scope !== "EVENT") throw new InvalidPermissionScopeError();

    for (const existing of this.assignments.values()) {
      if (
        existing.eventId === input.eventId &&
        existing.userId === input.userId &&
        existing.roleId === input.roleId &&
        existing.status === "ACTIVE"
      ) {
        throw new AssignmentAlreadyExistsError();
      }
    }

    const record: EventAssignmentRecord = {
      id: randomUUID(),
      eventId: input.eventId,
      userId: input.userId,
      roleId: input.roleId,
      roleName: role.name,
      rolePermissions: role.permissionCodes,
      status: "ACTIVE",
      assignedById: input.actorUserId,
      revokedAt: null,
      revocationReason: null,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.assignments.set(record.id, record);
    user.authzVersion += 1;
    this.outbox.push({
      eventType: "rbac.event_assignment_created",
      aggregateId: record.id,
      correlationId: input.correlationId,
    });
    return record;
  }

  async updateEventAssignment(input: UpdateEventAssignmentInput): Promise<EventAssignmentRecord> {
    const existing = this.assignments.get(input.assignmentId);
    if (!existing || existing.eventId !== input.eventId || existing.status !== "ACTIVE") {
      throw new AssignmentNotFoundError();
    }
    if (existing.version !== input.expectedVersion) throw new AssignmentVersionConflictError();
    const role = this.roles.get(input.roleId);
    if (!role) throw new RoleNotFoundError();
    const updated: EventAssignmentRecord = {
      ...existing,
      roleId: input.roleId,
      roleName: role.name,
      rolePermissions: role.permissionCodes,
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.assignments.set(updated.id, updated);
    const user = this.users.get(existing.userId);
    if (user) user.authzVersion += 1;
    this.outbox.push({
      eventType: "rbac.event_assignment_updated",
      aggregateId: updated.id,
      correlationId: input.correlationId,
    });
    return updated;
  }

  async revokeEventAssignment(input: RevokeEventAssignmentInput): Promise<EventAssignmentRecord> {
    const existing = this.assignments.get(input.assignmentId);
    if (!existing || existing.eventId !== input.eventId || existing.status !== "ACTIVE") {
      throw new AssignmentNotFoundError();
    }
    if (existing.version !== input.expectedVersion) throw new AssignmentVersionConflictError();
    const updated: EventAssignmentRecord = {
      ...existing,
      status: "REVOKED",
      revokedAt: input.now,
      revocationReason: input.reason,
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.assignments.set(updated.id, updated);
    const user = this.users.get(existing.userId);
    if (user) user.authzVersion += 1;
    this.outbox.push({
      eventType: "rbac.event_assignment_revoked",
      aggregateId: updated.id,
      correlationId: input.correlationId,
    });
    return updated;
  }
}

describe("RbacService and Delegation Ceiling HTTP (WG-S2-05)", () => {
  it("enforces delegation ceiling, prevents role/scope escalation, bumps authzVersion, and emits audit outbox", async () => {
    const internalToken = randomBytes(32).toString("hex");
    const env: ServiceEnv = parseServiceEnv({
      NODE_ENV: "test",
      INTERNAL_SERVICE_TOKEN: internalToken,
    });
    const store = new InMemoryRbacStore();
    const rbacService = new RbacService(store, { check: async () => undefined });
    const logSpy = jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);

    const app = await NestFactory.create(
      {
        module: class TestRbacHttpModule {},
        controllers: [RolesController, EventAssignmentsController, InternalRbacController],
        providers: [
          { provide: SERVICE_ENV_TOKEN, useValue: env },
          { provide: RBAC_STORE_PORT, useValue: store },
          { provide: RbacService, useValue: rbacService },
          RolesController,
          EventAssignmentsController,
          InternalRbacController,
        ],
      },
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const platformAdminId = randomUUID();
      const partialPlatformAdminId = randomUUID();
      const ownerId = randomUUID();
      const eventAdminId = randomUUID();
      const collectorId = randomUUID();
      const eventA = randomUUID();
      const eventB = randomUUID();

      for (const id of [
        platformAdminId,
        partialPlatformAdminId,
        ownerId,
        eventAdminId,
        collectorId,
      ]) {
        store.users.set(id, { id, status: "ACTIVE", authzVersion: 1 });
      }

      const requireRole = async (scope: RoleScope, name: string): Promise<RoleRecord> => {
        const found = await store.findRoleByScopeName(scope, name);
        if (!found) throw new Error(`Missing role ${scope}:${name}`);
        return found;
      };

      const platformAdminRole = await requireRole("PLATFORM", "PLATFORM_ADMIN");
      const ownerRole = await requireRole("EVENT", "OWNER");
      const eventAdminRole = await requireRole("EVENT", "EVENT_ADMIN");
      const collectorRole = await requireRole("EVENT", "COLLECTOR");

      await store.assignPlatformRole({
        userId: platformAdminId,
        roleId: platformAdminRole.id,
        actorUserId: platformAdminId,
        correlationId: randomUUID(),
        now: new Date(),
      });

      const partialRole = await rbacService.createRole(platformAdminId, {
        scope: "PLATFORM",
        name: "LIMITED_ROLE_READER_ADMIN",
        description: "Can read and manage custom roles except users.manage",
        permissionCodes: ["roles.read", "roles.manage"],
      });
      await store.assignPlatformRole({
        userId: partialPlatformAdminId,
        roleId: partialRole.id,
        actorUserId: platformAdminId,
        correlationId: randomUUID(),
        now: new Date(),
      });

      const partialHeaders = {
        authorization: `Bearer ${internalToken}`,
        "x-actor-id": partialPlatformAdminId,
        "content-type": "application/json",
      };

      // 1. Delegation ceiling: partial platform admin CANNOT create a role granting users.manage (escalating beyond own ceiling).
      const escalateCreateRes = await fetch(`${baseUrl}/roles`, {
        method: "POST",
        headers: partialHeaders,
        body: JSON.stringify({
          scope: "PLATFORM",
          name: "ESCALATED_ADMIN",
          description: "Attempted escalation",
          permissionCodes: ["roles.read", "users.manage"],
        }),
      });
      expect(escalateCreateRes.status).toBe(403);

      // Custom EVENT role cannot hold PLATFORM permissions (cross-scope injection rejected 422).
      const crossScopeRoleRes = await fetch(`${baseUrl}/roles`, {
        method: "POST",
        headers: partialHeaders,
        body: JSON.stringify({
          scope: "EVENT",
          name: "CROSS_SCOPE_ROLE",
          description: "Attempted cross-scope permission",
          permissionCodes: ["users.manage"],
        }),
      });
      expect(crossScopeRoleRes.status).toBe(422);
      const custom = await rbacService.createRole(platformAdminId, {
        scope: "EVENT",
        name: "CUSTOM_READER",
        description: "Test reader",
        permissionCodes: ["gifts.read"],
      });
      for (const [method, path, body] of [
        [
          "POST",
          "/roles",
          { scope: "EVENT", name: "PRIVATE_READER", description: "Test private reader" },
        ],
        ["PUT", "/roles/" + custom.id + "/permissions", { expectedVersion: custom.version }],
      ] as const) {
        const response = await fetch(baseUrl + path, {
          method,
          headers: partialHeaders,
          body: JSON.stringify({ ...body, permissionCodes: ["gifts.history"] }),
        });
        expect(response.status).toBe(403);
      }

      // System role permissions cannot be mutated directly (403).
      const mutateSystemRes = await fetch(`${baseUrl}/roles/${ownerRole.id}/permissions`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${internalToken}`,
          "x-actor-id": platformAdminId,
          "content-type": "application/json",
        },
        body: JSON.stringify({ permissionCodes: ["events.read"], expectedVersion: 1 }),
      });
      expect(mutateSystemRes.status).toBe(403);

      // 2. Bootstrap OWNER on eventA via trusted internal endpoint, then verify event delegation ceiling.
      const bootOwnerRes = await fetch(`${baseUrl}/internal/events/${eventA}/owner-assignment`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${internalToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ownerUserId: ownerId }),
      });
      expect(bootOwnerRes.status).toBe(201);

      const ownerHeaders = {
        authorization: `Bearer ${internalToken}`,
        "x-actor-id": ownerId,
        "content-type": "application/json",
      };

      // Owner grants EVENT_ADMIN to eventAdminId on eventA.
      const grantAdminRes = await fetch(`${baseUrl}/events/${eventA}/assignments`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ userId: eventAdminId, roleId: eventAdminRole.id }),
      });
      expect(grantAdminRes.status).toBe(201);

      const adminAssignment = ((await grantAdminRes.json()) as { data: { id: string } }).data;
      const ownerAssignment = ((await bootOwnerRes.json()) as { data: { id: string } }).data;
      const eventAdminHeaders = {
        authorization: `Bearer ${internalToken}`,
        "x-actor-id": eventAdminId,
        "content-type": "application/json",
      };

      // Staff management cannot transfer or remove ownership, including by the owner.
      for (const [method, path, body, headers] of [
        ["POST", "", { userId: collectorId, roleId: ownerRole.id }, ownerHeaders],
        [
          "PATCH",
          "/" + ownerAssignment.id,
          { roleId: collectorRole.id, expectedVersion: 1 },
          ownerHeaders,
        ],
        ["DELETE", "/" + ownerAssignment.id, { expectedVersion: 1 }, ownerHeaders],
        [
          "PATCH",
          "/" + adminAssignment.id,
          { roleId: ownerRole.id, expectedVersion: 1 },
          ownerHeaders,
        ],
        [
          "PATCH",
          "/" + adminAssignment.id,
          { roleId: collectorRole.id, expectedVersion: 1 },
          eventAdminHeaders,
        ],
      ] as const) {
        const res = await fetch(baseUrl + "/events/" + eventA + "/assignments" + path, {
          method,
          headers,
          body: JSON.stringify(body),
        });
        expect(res.status).toBe(403);
      }

      // Delegated EVENT_ADMIN CAN assign COLLECTOR (strictly within EVENT_ADMIN ceiling).
      const assignCollectorRes = await fetch(`${baseUrl}/events/${eventA}/assignments`, {
        method: "POST",
        headers: eventAdminHeaders,
        body: JSON.stringify({ userId: collectorId, roleId: collectorRole.id }),
      });
      expect(assignCollectorRes.status).toBe(201);
      const collectorAssignment = (await assignCollectorRes.json()) as {
        data: { id: string; version: number };
      };

      // Delegated EVENT_ADMIN CANNOT escalate themselves or collector to OWNER (missing events.transition & gifts.verify).
      const selfEscalateRes = await fetch(`${baseUrl}/events/${eventA}/assignments`, {
        method: "POST",
        headers: eventAdminHeaders,
        body: JSON.stringify({ userId: eventAdminId, roleId: ownerRole.id }),
      });
      expect(selfEscalateRes.status).toBe(403);

      // Delegated EVENT_ADMIN CANNOT assign PLATFORM_ADMIN at event scope.
      const platformAtEventRes = await fetch(`${baseUrl}/events/${eventA}/assignments`, {
        method: "POST",
        headers: eventAdminHeaders,
        body: JSON.stringify({ userId: collectorId, roleId: platformAdminRole.id }),
      });
      expect(platformAtEventRes.status).toBe(403);

      // PLATFORM_ADMIN WITHOUT event assignment on eventA is denied 403 on event assignments (D03).
      const platformAccessEventRes = await fetch(`${baseUrl}/events/${eventA}/assignments`, {
        headers: {
          authorization: `Bearer ${internalToken}`,
          "x-actor-id": platformAdminId,
        },
      });
      expect(platformAccessEventRes.status).toBe(403);

      // Owner of eventA has ZERO access to eventB (cross-event isolation).
      const crossEventRes = await fetch(`${baseUrl}/events/${eventB}/assignments`, {
        headers: ownerHeaders,
      });
      expect(crossEventRes.status).toBe(403);

      // 3. Revoking collector assignment bumps authzVersion and removes effective permissions immediately.
      const prevVersion = store.users.get(collectorId)?.authzVersion ?? 0;
      const revokeRes = await fetch(
        `${baseUrl}/events/${eventA}/assignments/${collectorAssignment.data.id}`,
        {
          method: "DELETE",
          headers: eventAdminHeaders,
          body: JSON.stringify({
            expectedVersion: collectorAssignment.data.version,
            reason: "Shift completed",
          }),
        },
      );
      expect(revokeRes.status).toBe(200);
      expect(store.users.get(collectorId)?.authzVersion ?? 0).toBeGreaterThan(prevVersion);

      const permCheckRes = await fetch(
        `${baseUrl}/internal/users/${collectorId}/permissions?eventId=${eventA}`,
        { headers: { authorization: `Bearer ${internalToken}` } },
      );
      expect(permCheckRes.status).toBe(200);
      expect(
        ((await permCheckRes.json()) as { data: EffectivePermissionsSnapshot }).data,
      ).toMatchObject({
        hasEventAccess: false,
        eventPermissions: [],
      });

      // Verify outbox audit trail recorded all RBAC mutations.
      expect(store.outbox.map((e) => e.eventType)).toContain("rbac.event_assignment_created");
      expect(store.outbox.map((e) => e.eventType)).toContain("rbac.event_assignment_revoked");
    } finally {
      await app.close();
      logSpy.mockRestore();
    }
  });
});
