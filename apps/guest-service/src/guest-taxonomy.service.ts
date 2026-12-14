import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  Prisma,
  type GuestCategory,
  type GuestGroup,
  type PrismaClient,
} from "../generated/prisma/index.js";
import {
  createCategorySchema,
  createGroupSchema,
  decodeGuestCursor,
  deleteTaxonomySchema,
  encodeGuestCursor,
  listCategoriesQuerySchema,
  listGroupsQuerySchema,
  normalizeGuestName,
  updateCategorySchema,
  updateGroupSchema,
} from "./guest-fields.js";

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function presentCategory(row: GuestCategory) {
  return {
    id: row.id,
    eventId: row.eventId,
    name: row.name,
    normalizedName: row.normalizedName,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function presentGroup(row: GuestGroup & { _count?: { members: number } }) {
  return {
    id: row.id,
    eventId: row.eventId,
    name: row.name,
    normalizedName: row.normalizedName,
    description: row.description,
    memberCount: row._count?.members ?? 0,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Manages event-scoped guest categories, guest groups, and composite-constrained memberships.
 */
export class GuestTaxonomyService {
  constructor(private readonly db: PrismaClient) {}

  async listCategories(eventId: string, query: unknown) {
    const parsed = listCategoriesQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid category query");
    }
    const rows = await this.db.guestCategory.findMany({
      where: {
        eventId,
        ...(parsed.data.includeArchived === "true" ? {} : { archivedAt: null }),
      },
      orderBy: [{ normalizedName: "asc" }, { id: "asc" }],
    });
    return { data: rows.map(presentCategory) };
  }

  async createCategory(eventId: string, input: unknown, actorId: string, correlationId: string) {
    const parsed = createCategorySchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid category payload");
    }
    const normalizedName = normalizeGuestName(parsed.data.name);

    try {
      return await this.db.$transaction(async (tx) => {
        const created = await tx.guestCategory.create({
          data: {
            id: randomUUID(),
            eventId,
            name: parsed.data.name,
            normalizedName,
          },
        });
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: created.id,
            aggregateVersion: created.version,
            eventType: "guest.category_created",
            schemaVersion: 1,
            eventIdScope: eventId,
            correlationId,
            occurredAt: created.createdAt,
            payloadJson: { actorId, categoryId: created.id, eventIdScope: eventId },
          },
        });
        return presentCategory(created);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new ConflictException("Category name already exists in this event");
      }
      throw error;
    }
  }

  async updateCategory(
    eventId: string,
    categoryId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ) {
    const parsed = updateCategorySchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid category update payload");
    }
    const { expectedVersion, name, archived } = parsed.data;
    const nextVersion = expectedVersion + 1;

    try {
      return await this.db.$transaction(async (tx) => {
        const updated = await tx.guestCategory.updateMany({
          where: { id: categoryId, eventId, version: expectedVersion },
          data: {
            ...(name !== undefined ? { name, normalizedName: normalizeGuestName(name) } : {}),
            ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
            version: nextVersion,
          },
        });
        if (updated.count !== 1) {
          const exists = await tx.guestCategory.findFirst({
            where: { id: categoryId, eventId },
            select: { id: true },
          });
          if (!exists) throw new NotFoundException("Guest category not found");
          throw new ConflictException("Stale category version");
        }
        const fresh = await tx.guestCategory.findFirstOrThrow({
          where: { id: categoryId, eventId },
        });
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: fresh.id,
            aggregateVersion: fresh.version,
            eventType: "guest.category_updated",
            schemaVersion: 1,
            eventIdScope: eventId,
            correlationId,
            occurredAt: fresh.updatedAt,
            payloadJson: { actorId, categoryId: fresh.id, eventIdScope: eventId },
          },
        });
        return presentCategory(fresh);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new ConflictException("Category name already exists in this event");
      }
      throw error;
    }
  }

  async deleteCategory(
    eventId: string,
    categoryId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ) {
    const parsed = deleteTaxonomySchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid category deletion payload");
    }
    const { expectedVersion } = parsed.data;

    return this.db.$transaction(async (tx) => {
      const existing = await tx.guestCategory.findFirst({
        where: { id: categoryId, eventId },
        select: { id: true, version: true },
      });
      if (!existing) {
        throw new NotFoundException("Guest category not found");
      }
      if (existing.version !== expectedVersion) {
        throw new ConflictException("Stale category version");
      }

      // Reference policy: referenced categories (active or archived guests) cannot be deleted.
      const refs = await tx.guest.count({ where: { eventId, categoryId } });
      if (refs > 0) {
        throw new ConflictException(
          "Category is referenced by existing guests; archive it instead",
        );
      }

      const deleted = await tx.guestCategory.deleteMany({
        where: { id: categoryId, eventId, version: expectedVersion },
      });
      if (deleted.count !== 1) {
        throw new ConflictException("Stale category version");
      }

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: categoryId,
          aggregateVersion: expectedVersion + 1,
          eventType: "guest.category_deleted",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: new Date(),
          payloadJson: { actorId, categoryId, eventIdScope: eventId },
        },
      });
      return { deleted: true, id: categoryId };
    });
  }

  async listGroups(eventId: string, query: unknown) {
    const parsed = listGroupsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid group query");
    }
    const { q, limit, cursor } = parsed.data;
    const decodedCursor = cursor ? decodeGuestCursor(cursor) : null;
    if (cursor && !decodedCursor) {
      throw new BadRequestException("Invalid pagination cursor");
    }

    const rows = await this.db.guestGroup.findMany({
      where: {
        eventId,
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
        ...(decodedCursor
          ? {
              OR: [
                { createdAt: { lt: decodedCursor.createdAt } },
                { createdAt: decodedCursor.createdAt, id: { lt: decodedCursor.id } },
              ],
            }
          : {}),
      },
      include: { _count: { select: { members: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const tail = page.at(-1);
    const nextCursor = hasMore && tail ? encodeGuestCursor(tail.createdAt, tail.id) : null;
    return { data: page.map(presentGroup), meta: { nextCursor } };
  }

  async createGroup(eventId: string, input: unknown, actorId: string, correlationId: string) {
    const parsed = createGroupSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid group payload");
    }
    const normalizedName = normalizeGuestName(parsed.data.name);

    try {
      return await this.db.$transaction(async (tx) => {
        const created = await tx.guestGroup.create({
          data: {
            id: randomUUID(),
            eventId,
            name: parsed.data.name,
            normalizedName,
            description: parsed.data.description ?? null,
          },
          include: { _count: { select: { members: true } } },
        });
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: created.id,
            aggregateVersion: created.version,
            eventType: "guest.group_created",
            schemaVersion: 1,
            eventIdScope: eventId,
            correlationId,
            occurredAt: created.createdAt,
            payloadJson: { actorId, groupId: created.id, eventIdScope: eventId },
          },
        });
        return presentGroup(created);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new ConflictException("Group name already exists in this event");
      }
      throw error;
    }
  }

  async updateGroup(
    eventId: string,
    groupId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ) {
    const parsed = updateGroupSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid group update payload");
    }
    const { expectedVersion, name, description } = parsed.data;
    const nextVersion = expectedVersion + 1;

    try {
      return await this.db.$transaction(async (tx) => {
        const updated = await tx.guestGroup.updateMany({
          where: { id: groupId, eventId, version: expectedVersion },
          data: {
            ...(name !== undefined ? { name, normalizedName: normalizeGuestName(name) } : {}),
            ...(description !== undefined ? { description } : {}),
            version: nextVersion,
          },
        });
        if (updated.count !== 1) {
          const exists = await tx.guestGroup.findFirst({
            where: { id: groupId, eventId },
            select: { id: true },
          });
          if (!exists) throw new NotFoundException("Guest group not found");
          throw new ConflictException("Stale group version");
        }
        const fresh = await tx.guestGroup.findFirstOrThrow({
          where: { id: groupId, eventId },
          include: { _count: { select: { members: true } } },
        });
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: fresh.id,
            aggregateVersion: fresh.version,
            eventType: "guest.group_updated",
            schemaVersion: 1,
            eventIdScope: eventId,
            correlationId,
            occurredAt: fresh.updatedAt,
            payloadJson: { actorId, groupId: fresh.id, eventIdScope: eventId },
          },
        });
        return presentGroup(fresh);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        throw new ConflictException("Group name already exists in this event");
      }
      throw error;
    }
  }

  async deleteGroup(
    eventId: string,
    groupId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ) {
    const parsed = deleteTaxonomySchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid group deletion payload");
    }
    const { expectedVersion } = parsed.data;

    return this.db.$transaction(async (tx) => {
      const existing = await tx.guestGroup.findFirst({
        where: { id: groupId, eventId },
        select: { id: true, version: true },
      });
      if (!existing) {
        throw new NotFoundException("Guest group not found");
      }
      if (existing.version !== expectedVersion) {
        throw new ConflictException("Stale group version");
      }
      const deleted = await tx.guestGroup.deleteMany({
        where: { id: groupId, eventId, version: expectedVersion },
      });
      if (deleted.count !== 1) {
        throw new ConflictException("Stale group version");
      }
      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: groupId,
          aggregateVersion: expectedVersion + 1,
          eventType: "guest.group_deleted",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: new Date(),
          payloadJson: { actorId, groupId, eventIdScope: eventId },
        },
      });
      return { deleted: true, id: groupId };
    });
  }

  async listGroupMembers(eventId: string, groupId: string) {
    const group = await this.db.guestGroup.findFirst({
      where: { id: groupId, eventId },
      select: { id: true },
    });
    if (!group) {
      throw new NotFoundException("Guest group not found");
    }
    const rows = await this.db.guestGroupMember.findMany({
      where: { eventId, groupId },
      include: {
        guest: {
          select: { id: true, name: true, normalizedName: true, archivedAt: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      data: rows.map((row) => ({
        id: row.id,
        eventId: row.eventId,
        groupId: row.groupId,
        guestId: row.guestId,
        guestName: row.guest.name,
        guestArchivedAt: row.guest.archivedAt ? row.guest.archivedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async addGroupMember(
    eventId: string,
    groupId: string,
    guestId: string,
    actorId: string,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const [group, guest] = await Promise.all([
        tx.guestGroup.findFirst({ where: { id: groupId, eventId }, select: { id: true } }),
        tx.guest.findFirst({
          where: { id: guestId, eventId },
          select: { id: true, archivedAt: true },
        }),
      ]);
      if (!group) {
        throw new NotFoundException("Guest group not found");
      }
      if (!guest) {
        throw new NotFoundException("Guest not found");
      }
      if (guest.archivedAt) {
        throw new ConflictException("Archived guest cannot be added to a group");
      }

      const inserted = await tx.guestGroupMember.createMany({
        data: [{ id: randomUUID(), eventId, groupId, guestId }],
        skipDuplicates: true,
      });
      const member = await tx.guestGroupMember.findUniqueOrThrow({
        where: { eventId_groupId_guestId: { eventId, groupId, guestId } },
      });
      if (inserted.count === 1) {
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: member.id,
            aggregateVersion: 1,
            eventType: "guest.group_member_added",
            schemaVersion: 1,
            eventIdScope: eventId,
            correlationId,
            occurredAt: member.createdAt,
            payloadJson: { actorId, groupId, guestId, eventIdScope: eventId },
          },
        });
      }
      return {
        id: member.id,
        eventId: member.eventId,
        groupId: member.groupId,
        guestId: member.guestId,
        createdAt: member.createdAt.toISOString(),
      };
    });
  }

  async removeGroupMember(
    eventId: string,
    groupId: string,
    guestId: string,
    actorId: string,
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const group = await tx.guestGroup.findFirst({
        where: { id: groupId, eventId },
        select: { id: true },
      });
      if (!group) {
        throw new NotFoundException("Guest group not found");
      }
      const deleted = await tx.guestGroupMember.deleteMany({
        where: { eventId, groupId, guestId },
      });
      if (deleted.count === 0) {
        throw new NotFoundException("Group membership not found");
      }
      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: groupId,
          aggregateVersion: 1,
          eventType: "guest.group_member_removed",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: new Date(),
          payloadJson: { actorId, groupId, guestId, eventIdScope: eventId },
        },
      });
      return { removed: true, groupId, guestId };
    });
  }
}
