import {
  CURRENCY_CODES,
  CURRENCY_POLICY,
  GIFT_STATUSES,
  GIFT_TYPES,
  type CurrencyCode,
} from "@wgms/contracts";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";

const id = z.uuid().toLowerCase();
export const filtersSchema = z
  .strictObject({
    categoryId: id.optional(),
    guestCategoryId: id.optional(),
    collectorId: id.optional(),
    guestId: id.optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    status: z.enum(GIFT_STATUSES).optional(),
    type: z.enum(GIFT_TYPES).optional(),
    currency: z.enum(CURRENCY_CODES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    groupBy: z
      .enum(["event", "category", "guestCategory", "collector", "guest", "date"])
      .default("event"),
    limit: z
      .string()
      .regex(/^[1-9]\d?0?$/)
      .transform(Number)
      .pipe(z.number().max(100))
      .default(50),
    offset: z
      .string()
      .regex(/^(0|[1-9]\d{0,6})$/)
      .transform(Number)
      .default(0),
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to);

export const authoritySchema = z
  .object({
    eventId: id,
    snapshotAt: z.iso.datetime(),
    watermark: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    totals: z
      .array(
        z.object({
          currency: z.enum(CURRENCY_CODES),
          verifiedCount: z.int().nonnegative(),
          verifiedTotal: z.string().regex(/^(0|[1-9]\d*)(\.\d{2})?$/),
        }),
      )
      .length(CURRENCY_CODES.length),
  })
  .refine((a) =>
    CURRENCY_CODES.every((code) =>
      a.totals.some(
        (t) =>
          t.currency === code &&
          t.verifiedTotal.includes(".") === (CURRENCY_POLICY[code].decimals === 2),
      ),
    ),
  );

type Row = {
  dimension: string | null;
  status: string;
  type: string;
  currency: CurrencyCode | null;
  count: number;
  amount: Prisma.Decimal | null;
  estimate: Prisma.Decimal | null;
};

export async function summarize(
  db: PrismaClient,
  filters: z.infer<typeof filtersSchema>,
  timezone: string,
  authority: z.infer<typeof authoritySchema>,
  categories: Record<string, string | null>,
  exporting = false,
) {
  const { eventId } = authority;
  const day = Prisma.sql`("collectedAt" AT TIME ZONE ${timezone})::date`;
  const guestCategory = Prisma.sql`(${JSON.stringify(categories)}::jsonb ->> "guestId"::text)`;
  const dimension = {
    event: Prisma.sql`"eventId"::text`,
    category: Prisma.sql`"categoryId"::text`,
    collector: Prisma.sql`"collectorId"::text`,
    guest: Prisma.sql`"guestId"::text`,
    guestCategory,
    date: Prisma.sql`to_char(${day},'YYYY-MM-DD')`,
  }[filters.groupBy];
  const conditions = [Prisma.sql`"eventId"=${eventId}::uuid`];
  if (filters.categoryId) conditions.push(Prisma.sql`"categoryId"=${filters.categoryId}::uuid`);
  if (filters.guestCategoryId)
    conditions.push(Prisma.sql`${guestCategory}=${filters.guestCategoryId}`);
  if (filters.collectorId) conditions.push(Prisma.sql`"collectorId"=${filters.collectorId}::uuid`);
  if (filters.guestId) conditions.push(Prisma.sql`"guestId"=${filters.guestId}::uuid`);
  if (filters.status) conditions.push(Prisma.sql`status=${filters.status}`);
  if (filters.type) conditions.push(Prisma.sql`type=${filters.type}`);
  if (filters.currency)
    conditions.push(Prisma.sql`coalesce(currency,"estimateCurrency")=${filters.currency}`);
  if (filters.from) conditions.push(Prisma.sql`${day}>=${filters.from}::date`);
  if (filters.to) conditions.push(Prisma.sql`${day}<=${filters.to}::date`);
  if (filters.q)
    conditions.push(Prisma.sql`strpos(lower("categoryNameSnapshot"),lower(${filters.q}))>0`);

  // The authority covers the entire wedding even when the requested page is filtered.
  const [rows, cash, watermark, counts, versions] = await db.$transaction(
    [
      db.$queryRaw<Row[]>`
 WITH filtered AS (
 SELECT ${dimension} AS dimension,status,type,coalesce(currency,"estimateCurrency") AS unit,
 "effectiveAmount","estimateAmount" FROM "GiftProjection" WHERE ${Prisma.join(conditions, " AND ")}
 )
 SELECT dimension,status,type,unit AS currency,count(*)::int AS count,
 sum("effectiveAmount") FILTER (WHERE status='VERIFIED' AND type='CASH') AS amount,
 sum("estimateAmount") FILTER (WHERE type<>'CASH') AS estimate
 FROM filtered GROUP BY dimension,status,type,unit ORDER BY dimension,status,type,unit
 LIMIT ${exporting ? null : filters.limit + 1} OFFSET ${filters.offset}`,
      db.$queryRaw<{ currency: string; count: number; amount: Prisma.Decimal }[]>`
        SELECT currency, count(*)::int AS count, sum("effectiveAmount") AS amount
        FROM "GiftProjection"
        WHERE "eventId"=${eventId}::uuid AND status='VERIFIED' AND type='CASH'
        GROUP BY currency`,
      db.projectionCheckpoint.aggregate({
        where: { eventId, consumer: "reporting-service", partition: { startsWith: "gift:" } },
        _max: { updatedAt: true },
      }),
      db.$queryRaw<{ count: number; usd: Prisma.Decimal | null; khr: Prisma.Decimal | null }[]>`
        SELECT count(*)::int AS count,
          sum("effectiveAmount") FILTER (WHERE type='CASH' AND currency='USD') AS usd,
          sum("effectiveAmount") FILTER (WHERE type='CASH' AND currency='KHR') AS khr
        FROM "GiftProjection"
        WHERE status='VERIFIED' AND ${Prisma.join(conditions, " AND ")}`,
      db.$queryRaw<{ digest: string }[]>`
        SELECT encode(sha256(convert_to(coalesce(string_agg(
          "giftId"::text || ':' || "aggregateVersion"::text, ',' ORDER BY "giftId"
        ), ''), 'UTF8')), 'hex') AS digest
        FROM "GiftProjection" WHERE "eventId"=${eventId}::uuid AND ${!!authority.watermark}`,
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const totals = authority.totals.map((t) => {
    const row = cash.find((r) => r.currency === t.currency);
    const scale = CURRENCY_POLICY[t.currency].decimals;
    const projectedTotal = row?.amount.toFixed(scale) ?? (scale ? "0.00" : "0");
    const projectedCount = row?.count ?? 0;
    return {
      ...t,
      projectedCount,
      projectedTotal,
      matches: projectedCount === t.verifiedCount && projectedTotal === t.verifiedTotal,
    };
  });
  return {
    eventId,
    timezone,
    filters,
    freshness: {
      checkedAt: new Date().toISOString(),
      lastGiftAppliedAt: watermark._max.updatedAt,
      status: !totals.every((t) => t.matches)
        ? "STALE"
        : !authority.watermark
          ? "UNCONFIRMED"
          : authority.watermark === versions[0]?.digest
            ? "RECONCILED"
            : "STALE",
      sourceWatermark: authority.watermark,
    },
    reconciliation: { scope: "EVENT_VERIFIED_CASH", snapshotAt: authority.snapshotAt, totals },
    verifiedCount: counts[0]?.count ?? 0,
    verifiedCash: {
      USD: counts[0]?.usd?.toFixed(CURRENCY_POLICY.USD.decimals) ?? "0.00",
      KHR: counts[0]?.khr?.toFixed(CURRENCY_POLICY.KHR.decimals) ?? "0",
    },
    rows: (exporting ? rows : rows.slice(0, filters.limit)).map((r) => {
      const scale = r.currency ? CURRENCY_POLICY[r.currency].decimals : 0;
      return {
        dimension: r.dimension,
        status: r.status,
        type: r.type,
        currency: r.currency,
        count: r.count,
        verifiedAmount: r.amount?.toFixed(scale) ?? null,
        estimateAmount: r.estimate?.toFixed(scale) ?? null,
        unknownEstimates: r.type !== "CASH" && !r.currency ? r.count : 0,
      };
    }),
    nextOffset: !exporting && rows.length > filters.limit ? filters.offset + filters.limit : null,
  };
}
