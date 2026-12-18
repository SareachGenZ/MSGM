import { CURRENCY_POLICY } from "@wgms/contracts";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";

type Bucket = {
  date: string | null;
  records: number;
  physical: number;
  cash: number;
  awaitingVerification: number;
  verified: number;
  usd?: Prisma.Decimal | null;
  khr?: Prisma.Decimal | null;
};

export async function giftMetrics(
  db: PrismaClient,
  eventId: string,
  timezone: string,
  filters: { from?: string | undefined; to?: string | undefined },
  money: boolean,
) {
  const day = Prisma.sql`("collectedAt" AT TIME ZONE ${timezone})::date`;
  const conditions = [Prisma.sql`"eventId"=${eventId}::uuid`];
  if (filters.from) conditions.push(Prisma.sql`${day}>=${filters.from}::date`);
  if (filters.to) conditions.push(Prisma.sql`${day}<=${filters.to}::date`);
  const where = Prisma.join(conditions, " AND ");
  const amounts = money
    ? Prisma.sql`,
    sum("effectiveAmount") FILTER (WHERE status='VERIFIED' AND type='CASH' AND currency='USD') AS usd,
    sum("effectiveAmount") FILTER (WHERE status='VERIFIED' AND type='CASH' AND currency='KHR') AS khr`
    : Prisma.empty;
  // The empty grouping set supplies a zero-count overview even for an empty wedding.
  const [buckets, recentCollections, recentActivity] = await db.$transaction(
    [
      db.$queryRaw<Bucket[]>`
      SELECT to_char(local_day,'YYYY-MM-DD') AS date,count(*)::int AS records,
        count(*) FILTER (WHERE type='PHYSICAL')::int AS physical,
        count(*) FILTER (WHERE type='CASH')::int AS cash,
        count(*) FILTER (WHERE status='PENDING')::int AS "awaitingVerification",
        count(*) FILTER (WHERE status='VERIFIED')::int AS verified
        ${amounts}
      FROM (SELECT *,${day} AS local_day FROM "GiftProjection" WHERE ${where}) AS scoped
      GROUP BY GROUPING SETS ((),(local_day)) ORDER BY local_day NULLS FIRST`,
      db.$queryRaw<{ giftId: string; type: string; status: string; collectedAt: Date }[]>`
      SELECT "giftId",type,status,"collectedAt" FROM "GiftProjection" WHERE ${where}
      ORDER BY "collectedAt" DESC,"giftId" LIMIT 5`,
      db.$queryRaw<{ giftId: string; status: string; appliedAt: Date }[]>`
      SELECT g."giftId",g.status,c."updatedAt" AS "appliedAt"
      FROM (SELECT "eventId","giftId",status FROM "GiftProjection" WHERE ${where}) g
      JOIN "ProjectionCheckpoint" c ON c."eventId"=g."eventId"
        AND c.consumer='reporting-service' AND c.partition='gift:' || g."giftId"::text
      ORDER BY c."updatedAt" DESC,g."giftId" LIMIT 5`,
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const [overview, ...days] = buckets;
  if (!overview || overview.date !== null) throw new Error("Missing dashboard overview");
  function metrics({ records, physical, cash, awaitingVerification, verified, usd, khr }: Bucket) {
    return {
      records,
      physical,
      cash,
      awaitingVerification,
      verified,
      ...(money
        ? {
            verifiedCash: {
              USD: usd?.toFixed(CURRENCY_POLICY.USD.decimals) ?? "0.00",
              KHR: khr?.toFixed(CURRENCY_POLICY.KHR.decimals) ?? "0",
            },
          }
        : {}),
    };
  }
  return {
    ...metrics(overview),
    trend: days.map((row) => ({ date: row.date, ...metrics(row) })),
    recentCollections,
    recentActivity,
    freshness: { status: "UNCONFIRMED", lastGiftAppliedAt: recentActivity[0]?.appliedAt ?? null },
  };
}
