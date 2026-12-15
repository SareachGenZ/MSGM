import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { CORRECTION_STATUSES, CURRENCY_POLICY, type GiftHistoryDto } from "@wgms/contracts";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { giftAccess } from "./submission-access.js";

const filters = z
  .strictObject({
    guestId: z.uuid().toLowerCase().optional(),
    actorId: z.uuid().toLowerCase().optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.uuid().optional(),
  })
  .refine(({ from, to }) => !from || !to || Date.parse(from) < Date.parse(to));

export async function giftHistory(
  db: PrismaClient,
  env: ServiceEnv,
  eventId: string,
  giftId: string,
  actorId: string,
  correlationId: string,
  query: unknown,
) {
  const access = await giftAccess(env, actorId, eventId, correlationId, "gifts.history");
  if (!access) throw new ForbiddenException();
  const event = await access.readEvent();
  if (event?.eventId !== eventId) throw new NotFoundException();
  const parsed = filters.safeParse(query);
  if (!parsed.success) throw new BadRequestException();
  const { guestId, actorId: staff, from, to, limit, cursor } = parsed.data;
  const dates = { gte: from ? new Date(from) : undefined, lt: to ? new Date(to) : undefined };
  // A page groups each matching action with its revision and full decision context.
  const where: Prisma.GiftRevisionWhereInput = {
    eventId,
    giftId,
    OR:
      staff || from || to
        ? [
            { authorId: staff, createdAt: dates },
            { decisions: { some: { reviewerId: staff, decidedAt: dates } } },
            { proposals: { some: { requestedBy: staff, createdAt: dates } } },
          ]
        : undefined,
  };
  return db.$transaction(
    async (tx) => {
      const gift = await tx.gift.findFirst({ where: { eventId, id: giftId, guestId } });
      if (!gift) throw new NotFoundException();
      if (
        cursor &&
        !(await tx.giftRevision.findFirst({
          where: { ...where, id: cursor },
          select: { id: true },
        }))
      )
        throw new BadRequestException();
      const rows = await tx.giftRevision.findMany({
        where,
        orderBy: { revisionNo: "desc" },
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          decisions: { orderBy: [{ decidedAt: "asc" }, { id: "asc" }] },
          proposals: { take: 1 },
        },
      });
      const data: GiftHistoryDto = {
        eventId,
        giftId,
        reference: gift.reference,
        guestId: gift.guestId,
        collectorId: gift.collectorId,
        collectedAt: gift.collectedAt.toISOString(),
        type: gift.type,
        status: gift.status,
        version: gift.version,
        effectiveRevisionId: gift.effectiveRevisionId,
        revisions: rows.slice(0, limit).map((r) => {
          const c = r.proposals[0];
          return {
            id: r.id,
            revisionNo: r.revisionNo,
            authorId: r.authorId,
            createdAt: r.createdAt.toISOString(),
            categoryId: r.categoryId,
            description: r.description,
            amount:
              r.amount && r.currency
                ? r.amount.toFixed(CURRENCY_POLICY[r.currency].decimals)
                : null,
            currency: r.currency,
            estimateAmount:
              r.estimateAmount && r.estimateCurrency
                ? r.estimateAmount.toFixed(CURRENCY_POLICY[r.estimateCurrency].decimals)
                : null,
            estimateCurrency: r.estimateCurrency,
            correction: c
              ? {
                  id: c.id,
                  giftId,
                  baseRevisionId: c.baseRevisionId,
                  baseVersion: c.baseVersion,
                  status: z.enum(CORRECTION_STATUSES).parse(c.status),
                  decisionId: c.decisionId,
                  reason: c.reason,
                  requestedBy: c.requestedBy,
                  createdAt: c.createdAt.toISOString(),
                }
              : null,
            decisions: r.decisions.map((d) => ({
              id: d.id,
              reviewerId: d.reviewerId,
              decision: d.decision,
              reason: d.reason,
              decidedAt: d.decidedAt.toISOString(),
            })),
          };
        }),
      };
      const hasMore = rows.length > limit;
      const writable =
        gift.status === "VERIFIED" && !["ARCHIVED", "CANCELLED"].includes(event.status);
      const pending = writable
        ? await tx.giftCorrection.findFirst({
            where: { eventId, giftId, status: "PENDING" },
            select: { requestedBy: true, proposed: { select: { authorId: true } } },
          })
        : null;
      const categories = await tx.giftCategory.findMany({
        where: { eventId, type: gift.type },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      return {
        data,
        meta: {
          hasMore,
          nextCursor: hasMore ? rows[limit - 1]?.id : null,
          categories,
          allowedCurrencies: event.allowedCurrencies,
          canRequest: writable && access.canRequest && !pending,
          canReview:
            access.canReview &&
            !!pending &&
            ![gift.collectorId, pending.requestedBy, pending.proposed.authorId].includes(actorId),
        },
        correlationId,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
