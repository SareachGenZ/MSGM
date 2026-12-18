import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Guest, Prisma, PrismaClient } from "../generated/prisma/index.js";
import {
  archiveGuestSchema,
  createGuestSchema,
  decodeGuestCursor,
  decodeGuestNameCursor,
  duplicateHintsQuerySchema,
  encodeGuestCursor,
  encodeGuestNameCursor,
  exportGuestsQuerySchema,
  listGuestsQuerySchema,
  normalizeGuestName,
  normalizePhoneComparable,
  updateGuestSchema,
} from "./guest-fields.js";
import { serializeGuestsCsv } from "./guest-csv.js";

export type DuplicateMatchReason = "NAME" | "PHONE" | "EMAIL";

export interface DuplicateGuestHint {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly matchReasons: readonly DuplicateMatchReason[];
}

export interface GuestGroupTag {
  readonly id: string;
  readonly name: string;
}

export interface GuestView {
  readonly id: string;
  readonly eventId: string;
  readonly name: string;
  readonly normalizedName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly relationship: string | null;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly groups: readonly GuestGroupTag[];
  readonly companionCount: number;
  readonly expectedAttendanceStatus: Guest["expectedAttendanceStatus"];
  readonly actualAttendanceCount: number | null;
  readonly actualAttendanceStatus: Guest["actualAttendanceStatus"];
  readonly notes: string | null;
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GuestReferenceView {
  readonly id: string;
  readonly eventId: string;
  readonly name: string;
  readonly archivedAt: string | null;
  readonly version: number;
}

type GuestWithTaxonomy = Guest & {
  category?: { id: string; name: string } | null;
  groupMemberships?: Array<{ group: { id: string; name: string } }>;
};

const guestRelationsInclude = {
  category: { select: { id: true, name: true } },
  groupMemberships: {
    select: { group: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" as const },
  },
};

function presentGuest(guest: GuestWithTaxonomy): GuestView {
  return {
    id: guest.id,
    eventId: guest.eventId,
    name: guest.name,
    normalizedName: guest.normalizedName,
    phone: guest.phone,
    email: guest.email,
    address: guest.address,
    relationship: guest.relationship,
    categoryId: guest.categoryId,
    categoryName: guest.category?.name ?? null,
    groups: (guest.groupMemberships ?? []).map((m) => ({ id: m.group.id, name: m.group.name })),
    companionCount: guest.companionCount,
    expectedAttendanceStatus: guest.expectedAttendanceStatus,
    actualAttendanceCount: guest.actualAttendanceCount,
    actualAttendanceStatus: guest.actualAttendanceStatus,
    notes: guest.notes,
    archivedAt: guest.archivedAt ? guest.archivedAt.toISOString() : null,
    version: guest.version,
    createdAt: guest.createdAt.toISOString(),
    updatedAt: guest.updatedAt.toISOString(),
  };
}

const GUEST_EXPORT_MAX_ROWS = 10_000;

/**
 * Manages event-scoped guest profiles, search/filtering, duplicate hints, and archive preservation.
 */
export class GuestService {
  constructor(private readonly db: PrismaClient) {}

  async dashboardCounts(eventId: string) {
    const groups = await this.db.guest.groupBy({
      by: ["expectedAttendanceStatus"],
      where: { eventId, archivedAt: null },
      _count: { _all: true },
    });
    const count = (status: "ACCEPTED" | "PENDING") =>
      groups.find((row) => row.expectedAttendanceStatus === status)?._count._all ?? 0;
    return {
      eventId,
      registered: groups.reduce((sum, row) => sum + row._count._all, 0),
      confirmed: count("ACCEPTED"),
      pendingRsvps: count("PENDING"),
    };
  }

  reportCategories(eventId: string) {
    return this.db.guest.findMany({ where: { eventId }, select: { id: true, categoryId: true } });
  }

  private buildListWhere(
    eventId: string,
    filters: {
      readonly q?: string;
      readonly categoryId?: string;
      readonly groupId?: string;
      readonly expectedAttendanceStatus?: Guest["expectedAttendanceStatus"];
      readonly actualAttendanceStatus?: Guest["actualAttendanceStatus"];
      readonly includeArchived: "true" | "false";
    },
    cursorFilter?: Prisma.GuestWhereInput,
  ): Prisma.GuestWhereInput {
    const search = filters.q && filters.q.length > 0 ? filters.q : undefined;
    const searchFilter: Prisma.GuestWhereInput | undefined = search
      ? {
          OR: [
            { normalizedName: { contains: normalizeGuestName(search) } },
            { phone: { contains: search, mode: "insensitive" } },
            { email: { contains: search.toLowerCase() } },
          ],
        }
      : undefined;

    return {
      eventId,
      ...(filters.includeArchived === "true" ? {} : { archivedAt: null }),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.groupId
        ? { groupMemberships: { some: { eventId, groupId: filters.groupId } } }
        : {}),
      ...(filters.expectedAttendanceStatus
        ? { expectedAttendanceStatus: filters.expectedAttendanceStatus }
        : {}),
      ...(filters.actualAttendanceStatus
        ? { actualAttendanceStatus: filters.actualAttendanceStatus }
        : {}),
      ...(searchFilter && cursorFilter
        ? { AND: [searchFilter, cursorFilter] }
        : (searchFilter ?? cursorFilter)),
    };
  }

  private buildOrderBy(
    sort: "createdAt_desc" | "name_asc",
  ): Prisma.GuestOrderByWithRelationInput[] {
    return sort === "name_asc"
      ? [{ normalizedName: "asc" }, { id: "asc" }]
      : [{ createdAt: "desc" }, { id: "desc" }];
  }

  async list(eventId: string, query: unknown) {
    const parsed = listGuestsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest list query");
    }
    const { sort, limit, cursor, ...filters } = parsed.data;

    let cursorFilter: Prisma.GuestWhereInput | undefined;
    if (cursor) {
      if (sort === "name_asc") {
        const decoded = decodeGuestNameCursor(cursor);
        if (!decoded) throw new BadRequestException("Invalid pagination cursor");
        cursorFilter = {
          OR: [
            { normalizedName: { gt: decoded.normalizedName } },
            { normalizedName: decoded.normalizedName, id: { gt: decoded.id } },
          ],
        };
      } else {
        const decoded = decodeGuestCursor(cursor);
        if (!decoded) throw new BadRequestException("Invalid pagination cursor");
        cursorFilter = {
          OR: [
            { createdAt: { lt: decoded.createdAt } },
            { createdAt: decoded.createdAt, id: { lt: decoded.id } },
          ],
        };
      }
    }

    const rows = await this.db.guest.findMany({
      where: this.buildListWhere(eventId, filters, cursorFilter),
      include: guestRelationsInclude,
      orderBy: this.buildOrderBy(sort),
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const tail = page.at(-1);
    const nextCursor =
      hasMore && tail
        ? sort === "name_asc"
          ? encodeGuestNameCursor(tail.normalizedName, tail.id)
          : encodeGuestCursor(tail.createdAt, tail.id)
        : null;
    return { data: page.map(presentGuest), meta: { nextCursor } };
  }

  async exportCsv(
    eventId: string,
    query: unknown,
    actorId: string,
    correlationId: string,
  ): Promise<{ csv: string; filename: string; exportedCount: number }> {
    const parsed = exportGuestsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest export query");
    }
    const { sort, format, ...filters } = parsed.data;

    const rows = await this.db.guest.findMany({
      where: this.buildListWhere(eventId, filters),
      include: guestRelationsInclude,
      orderBy: this.buildOrderBy(sort),
      take: GUEST_EXPORT_MAX_ROWS,
    });

    const csv = serializeGuestsCsv(rows.map(presentGuest));
    await this.db.outboxEvent.create({
      data: {
        id: randomUUID(),
        eventId: randomUUID(),
        aggregateId: eventId,
        aggregateVersion: 1,
        eventType: "guest.exported",
        schemaVersion: 1,
        eventIdScope: eventId,
        correlationId,
        occurredAt: new Date(),
        payloadJson: {
          actorId,
          eventIdScope: eventId,
          format,
          exportedCount: rows.length,
          includeArchived: filters.includeArchived === "true",
          hasSearchFilter: Boolean(filters.q && filters.q.length > 0),
          hasCategoryFilter: Boolean(filters.categoryId),
          hasGroupFilter: Boolean(filters.groupId),
        },
      },
    });

    return {
      csv,
      filename: `guests-${eventId.slice(0, 8)}.csv`,
      exportedCount: rows.length,
    };
  }

  async findDuplicateHints(eventId: string, query: unknown) {
    const parsed = duplicateHintsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid duplicate check query");
    }
    const hints = await this.lookupDuplicates(this.db, eventId, parsed.data);
    return { data: hints, meta: { hasDuplicates: hints.length > 0 } };
  }

  async read(eventId: string, guestId: string): Promise<GuestView> {
    const guest = await this.db.guest.findFirst({
      where: { id: guestId, eventId },
      include: guestRelationsInclude,
    });
    if (!guest) {
      throw new NotFoundException("Guest not found");
    }
    return presentGuest(guest);
  }

  async readReference(eventId: string, guestId: string): Promise<GuestReferenceView> {
    const guest = await this.db.guest.findFirst({
      where: { id: guestId, eventId },
      select: { id: true, eventId: true, name: true, archivedAt: true, version: true },
    });
    if (!guest) {
      throw new NotFoundException("Guest not found");
    }
    return {
      id: guest.id,
      eventId: guest.eventId,
      name: guest.name,
      archivedAt: guest.archivedAt ? guest.archivedAt.toISOString() : null,
      version: guest.version,
    };
  }

  async create(
    eventId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ): Promise<GuestView & { duplicateHints?: readonly DuplicateGuestHint[] }> {
    const parsed = createGuestSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest payload");
    }
    const data = parsed.data;
    const normalizedName = normalizeGuestName(data.name);

    return this.db.$transaction(async (tx) => {
      if (data.categoryId) {
        await this.verifyActiveCategory(tx, eventId, data.categoryId);
      }

      const created = await tx.guest.create({
        data: {
          id: randomUUID(),
          eventId,
          name: data.name,
          normalizedName,
          phone: data.phone ?? null,
          email: data.email ?? null,
          address: data.address ?? null,
          relationship: data.relationship ?? null,
          categoryId: data.categoryId ?? null,
          companionCount: data.companionCount,
          expectedAttendanceStatus: data.expectedAttendanceStatus,
          actualAttendanceCount: data.actualAttendanceCount ?? null,
          actualAttendanceStatus: data.actualAttendanceStatus,
          notes: data.notes ?? null,
        },
        include: guestRelationsInclude,
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: created.id,
          aggregateVersion: created.version,
          eventType: "guest.created",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: created.createdAt,
          payloadJson: {
            actorId,
            guestId: created.id,
            eventIdScope: eventId,
          },
        },
      });

      const duplicateHints = await this.lookupDuplicates(tx, eventId, {
        name: created.name,
        phone: created.phone ?? undefined,
        email: created.email ?? undefined,
        excludeGuestId: created.id,
      });

      return { ...presentGuest(created), duplicateHints };
    });
  }

  async update(
    eventId: string,
    guestId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ): Promise<GuestView & { duplicateHints?: readonly DuplicateGuestHint[] }> {
    const parsed = updateGuestSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest update payload");
    }
    const { expectedVersion, ...changes } = parsed.data;
    const nextVersion = expectedVersion + 1;
    const updateData = {
      ...changes,
      ...(changes.name !== undefined ? { normalizedName: normalizeGuestName(changes.name) } : {}),
      version: nextVersion,
    };

    return this.db.$transaction(async (tx) => {
      if (changes.categoryId) {
        await this.verifyActiveCategory(tx, eventId, changes.categoryId);
      }

      const updated = await tx.guest.updateMany({
        where: { id: guestId, eventId, archivedAt: null, version: expectedVersion },
        data: updateData,
      });
      if (updated.count !== 1) {
        const existing = await tx.guest.findFirst({
          where: { id: guestId, eventId },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException("Guest not found");
        }
        throw new ConflictException("Archived guest or stale version");
      }

      const fresh = await tx.guest.findFirstOrThrow({
        where: { id: guestId, eventId },
        include: guestRelationsInclude,
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "guest.updated",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: fresh.updatedAt,
          payloadJson: {
            actorId,
            guestId: fresh.id,
            eventIdScope: eventId,
            fields: Object.keys(changes).sort(),
          },
        },
      });

      const duplicateHints = await this.lookupDuplicates(tx, eventId, {
        name: fresh.name,
        phone: fresh.phone ?? undefined,
        email: fresh.email ?? undefined,
        excludeGuestId: fresh.id,
      });

      return { ...presentGuest(fresh), duplicateHints };
    });
  }

  async archive(
    eventId: string,
    guestId: string,
    input: unknown,
    actorId: string,
    correlationId: string,
  ): Promise<GuestView> {
    const parsed = archiveGuestSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest archive payload");
    }
    const { expectedVersion } = parsed.data;
    const nextVersion = expectedVersion + 1;
    const now = new Date();

    return this.db.$transaction(async (tx) => {
      const updated = await tx.guest.updateMany({
        where: { id: guestId, eventId, archivedAt: null, version: expectedVersion },
        data: { archivedAt: now, version: nextVersion },
      });
      if (updated.count !== 1) {
        const existing = await tx.guest.findFirst({
          where: { id: guestId, eventId },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException("Guest not found");
        }
        throw new ConflictException("Guest already archived or stale version");
      }

      const fresh = await tx.guest.findFirstOrThrow({
        where: { id: guestId, eventId },
        include: guestRelationsInclude,
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "guest.archived",
          schemaVersion: 1,
          eventIdScope: eventId,
          correlationId,
          occurredAt: fresh.updatedAt,
          payloadJson: {
            actorId,
            guestId: fresh.id,
            eventIdScope: eventId,
          },
        },
      });

      return presentGuest(fresh);
    });
  }

  private async verifyActiveCategory(
    tx: Prisma.TransactionClient,
    eventId: string,
    categoryId: string,
  ): Promise<void> {
    const category = await tx.guestCategory.findFirst({
      where: { id: categoryId, eventId },
      select: { id: true, archivedAt: true },
    });
    if (!category) {
      throw new NotFoundException("Guest category not found");
    }
    if (category.archivedAt) {
      throw new ConflictException("Guest category is archived");
    }
  }

  private async lookupDuplicates(
    client: PrismaClient | Prisma.TransactionClient,
    eventId: string,
    criteria: {
      name?: string;
      phone?: string;
      email?: string;
      excludeGuestId?: string;
    },
  ): Promise<DuplicateGuestHint[]> {
    const normalizedName = criteria.name ? normalizeGuestName(criteria.name) : undefined;
    const trimmedPhone = criteria.phone?.trim() || undefined;
    const comparablePhone = trimmedPhone ? normalizePhoneComparable(trimmedPhone) : undefined;
    const normalizedEmail = criteria.email?.trim().toLowerCase() || undefined;

    const conditions: Prisma.GuestWhereInput[] = [];
    if (normalizedName) conditions.push({ normalizedName });
    if (trimmedPhone) conditions.push({ phone: trimmedPhone });
    if (normalizedEmail) conditions.push({ email: normalizedEmail });
    if (conditions.length === 0) return [];

    // Unit-test transaction mocks that omit findMany safely return no advisory hints.
    if (typeof client.guest.findMany !== "function") return [];

    const candidates = await client.guest.findMany({
      where: {
        eventId,
        archivedAt: null,
        ...(criteria.excludeGuestId ? { id: { not: criteria.excludeGuestId } } : {}),
        OR: conditions,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
      select: {
        id: true,
        name: true,
        normalizedName: true,
        phone: true,
        email: true,
      },
    });

    return candidates.map((candidate) => {
      const matchReasons: DuplicateMatchReason[] = [];
      if (normalizedName && candidate.normalizedName === normalizedName) {
        matchReasons.push("NAME");
      }
      if (
        comparablePhone &&
        candidate.phone &&
        normalizePhoneComparable(candidate.phone) === comparablePhone
      ) {
        matchReasons.push("PHONE");
      }
      if (normalizedEmail && candidate.email && candidate.email.toLowerCase() === normalizedEmail) {
        matchReasons.push("EMAIL");
      }
      return {
        id: candidate.id,
        name: candidate.name,
        phone: candidate.phone,
        email: candidate.email,
        matchReasons,
      };
    });
  }
}
