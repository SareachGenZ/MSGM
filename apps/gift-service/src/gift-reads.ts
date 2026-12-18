import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { CURRENCY_POLICY, type GiftSummaryDto, type GiftFormOptions } from "@wgms/contracts";
import { z } from "zod";
import type { PrismaClient, GiftCurrency, Prisma } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { sessionSummary } from "./session-summary.js";
import { giftAccess } from "./submission-access.js";
import { giftHistory } from "./gift-history.js";
import { verifiedCashSnapshot } from "./reconciliation.js";

const assigned = z.object({
  actorId: z.uuid(),
  eventId: z.uuid(),
  sessions: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
const filters = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(80).optional(),
});
const include = {
  effectiveRevision: true,
  revisions: { orderBy: { revisionNo: "desc" }, take: 1 },
  category: { select: { name: true } },
} satisfies Prisma.GiftInclude;
function amount(value: Prisma.Decimal | null, code: GiftCurrency | null) {
  return value && code ? value.toFixed(CURRENCY_POLICY[code].decimals) : null;
}
function present(row: Prisma.GiftGetPayload<{ include: typeof include }>) {
  const revision = row.status === "VERIFIED" ? row.effectiveRevision : row.revisions[0];
  if (!revision) throw new ServiceUnavailableException();
  const { id, eventId, guestId, sessionId, categoryId, reference, status, version, type } = row;
  return {
    id,
    eventId,
    guestId,
    sessionId,
    categoryId,
    reference,
    status,
    version,
    type,
    categoryName: row.category?.name ?? null,
    description: revision.description,
    amount: amount(revision.amount, revision.currency),
    currency: revision.currency,
    estimateAmount: amount(revision.estimateAmount, revision.estimateCurrency),
    estimateCurrency: revision.estimateCurrency,
    collectedAt: row.collectedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  } satisfies GiftSummaryDto & { categoryName: string | null };
}

export class GiftReads {
  constructor(
    private readonly db: PrismaClient,
    private readonly env: ServiceEnv,
  ) {}
  async reconcile(
    eventId: string,
    actorId: string,
    correlationId: string,
    includeWatermark = false,
  ) {
    const access = await giftAccess(this.env, actorId, eventId, correlationId, "reports.read");
    if (!access) throw new ForbiddenException();
    if ((await access.readEvent())?.eventId !== eventId) throw new NotFoundException();
    const { watermark, ...snapshot } = await verifiedCashSnapshot(
      this.db,
      eventId,
      includeWatermark,
    );
    return { data: includeWatermark ? { ...snapshot, watermark } : snapshot, correlationId };
  }
  history(eventId: string, giftId: string, actorId: string, correlationId: string, query: unknown) {
    return giftHistory(this.db, this.env, eventId, giftId, actorId, correlationId, query);
  }
  summary(eventId: string, sessionId: string, actorId: string, correlationId: string) {
    return sessionSummary(this.db, this.env, eventId, sessionId, actorId, correlationId);
  }
  async read(
    eventId: string,
    actorId: string,
    correlationId: string,
    resource: string | undefined,
    query: unknown,
    review = false,
  ) {
    const access = await giftAccess(
      this.env,
      actorId,
      eventId,
      correlationId,
      review ? "gifts.verify" : resource === "options" ? "gifts.submit" : "gifts.read",
    );
    if (!access) throw new ForbiddenException();
    const event = await access.readEvent();
    if (event?.eventId !== eventId) throw new NotFoundException();
    if (resource && !z.strictObject({}).safeParse(query).success) throw new BadRequestException();
    if (review && (event.status === "ARCHIVED" || event.status === "CANCELLED"))
      throw new ConflictException();
    if (review && resource) {
      if (!z.uuid().safeParse(resource).success) throw new NotFoundException();
      const row = await this.db.gift.findFirst({
        where: { eventId, id: resource },
        select: {
          id: true,
          eventId: true,
          status: true,
          version: true,
          collectorId: true,
          revisions: { orderBy: { revisionNo: "desc" }, take: 1, select: { authorId: true } },
        },
      });
      if (!row) throw new NotFoundException();
      if (!row.revisions[0] || row.collectorId === actorId || row.revisions[0].authorId === actorId)
        throw new ForbiddenException();
      if (row.status !== "PENDING") throw new ConflictException();
      return {
        data: { id: row.id, eventId: row.eventId, version: row.version, status: row.status },
        correlationId,
      };
    }
    if (resource === "options") {
      const active = event.status === "ACTIVE";
      const result = active
        ? await access.read(access.collection, "/sessions/assigned/" + actorId, assigned)
        : null;
      if (active && (result?.eventId !== eventId || result.actorId !== actorId))
        throw new ServiceUnavailableException();
      const categories = active
        ? await this.db.giftCategory.findMany({
            where: { eventId },
            orderBy: { name: "asc" },
            select: { id: true, name: true, type: true },
          })
        : [];
      return {
        data: {
          eventId,
          active,
          allowedCurrencies: event.allowedCurrencies,
          sessions: result?.sessions ?? [],
          categories,
        } satisfies GiftFormOptions,
        correlationId,
      };
    }
    if (resource) {
      if (!z.uuid().safeParse(resource).success) throw new NotFoundException();
      const row = await this.db.gift.findFirst({ where: { eventId, id: resource }, include });
      if (!row) throw new NotFoundException();
      return { data: present(row), correlationId };
    }
    const parsed = filters.safeParse(query);
    if (!parsed.success) throw new BadRequestException();
    const { cursor, limit, q } = parsed.data;
    const where: Prisma.GiftWhereInput = {
      eventId,
      ...(review
        ? {
            status: "PENDING" as const,
            collectorId: { not: actorId },
            revisions: { none: { authorId: actorId } },
          }
        : {}),
      reference: q ? { contains: q, mode: "insensitive" as const } : undefined,
    };
    if (
      cursor &&
      !(await this.db.gift.findFirst({ where: { ...where, id: cursor }, select: { id: true } }))
    )
      throw new BadRequestException();
    const rows = await this.db.gift.findMany({
      where,
      include,
      orderBy: review
        ? [{ createdAt: "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const more = rows.length > limit;
    const data = rows.slice(0, limit).map(present);
    const pending =
      !review && access.canReadHistory && data.length
        ? await this.db.giftCorrection.findMany({
            where: { eventId, status: "PENDING", giftId: { in: data.map((row) => row.id) } },
            select: { giftId: true },
          })
        : [];
    return {
      data,
      meta: {
        ...(!review && access.canReadHistory
          ? { pendingCorrectionGiftIds: pending.map((row) => row.giftId) }
          : {}),
        hasMore: more,
        nextCursor: more ? rows[limit - 1]?.id : null,
        canSubmit: access.canSubmit,
      },
      correlationId,
    };
  }
}
