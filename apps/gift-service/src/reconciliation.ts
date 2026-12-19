import { ServiceUnavailableException } from "@nestjs/common";
import {
  CURRENCY_CODES,
  CURRENCY_POLICY,
  type CurrencyCode,
  type GiftReconciliationDto,
} from "@wgms/contracts";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

type Row = {
  watermark: string;
  snapshotAt: Date;
  currency: CurrencyCode;
  verifiedCount: number;
  amount: Prisma.Decimal;
};

// Only the effective pointer contributes. A newer proposal may still be pending
// or rejected. The currency list also gives an empty wedding explicit zeroes.
export async function verifiedCashSnapshot(
  db: PrismaClient,
  eventId: string,
  includeWatermark: boolean,
): Promise<GiftReconciliationDto & { watermark: string }> {
  const rows = await db.$queryRaw<Row[]>`
    WITH totals AS (
      SELECT r.currency, count(*)::int AS count, sum(r.amount) AS amount
      FROM "Gift" g
      JOIN "GiftRevision" r ON r."eventId" = g."eventId"
        AND r."giftId" = g.id AND r.id = g."effectiveRevisionId"
      WHERE g."eventId" = ${eventId}::uuid AND g.status = 'VERIFIED' AND g.type = 'CASH'
      GROUP BY r.currency
    )
    SELECT (SELECT encode(sha256(convert_to(coalesce(string_agg(
              g.id::text || ':' || coalesce(c."baseVersion",g.version)::text, ',' ORDER BY g.id
            ), ''), 'UTF8')), 'hex')
            FROM "Gift" g LEFT JOIN "GiftCorrection" c ON c."giftId"=g.id
            AND c."eventId"=g."eventId" AND c.status='PENDING'
            WHERE g."eventId"=${eventId}::uuid AND ${includeWatermark}) AS watermark,
           statement_timestamp() AS "snapshotAt", c.currency,
      coalesce(t.count, 0) AS "verifiedCount", coalesce(t.amount, 0::numeric) AS amount
    FROM unnest(enum_range(NULL::"GiftCurrency")) AS c(currency)
    LEFT JOIN totals t ON t.currency = c.currency
    ORDER BY c.currency
  `;
  const first = rows[0];
  if (!first || rows.length !== CURRENCY_CODES.length) throw new ServiceUnavailableException();
  return {
    eventId,
    watermark: first.watermark,
    snapshotAt: first.snapshotAt.toISOString(),
    totals: rows.map(({ currency, verifiedCount, amount }) => ({
      currency,
      verifiedCount,
      verifiedTotal: amount.toFixed(CURRENCY_POLICY[currency].decimals),
    })),
  };
}
