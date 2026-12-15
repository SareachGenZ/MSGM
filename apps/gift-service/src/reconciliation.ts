import { ServiceUnavailableException } from "@nestjs/common";
import {
  CURRENCY_CODES,
  CURRENCY_POLICY,
  type CurrencyCode,
  type GiftReconciliationDto,
} from "@wgms/contracts";
import type { Prisma, PrismaClient } from "../generated/prisma/index.js";

type Row = {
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
): Promise<GiftReconciliationDto> {
  const rows = await db.$queryRaw<Row[]>`
    WITH totals AS (
      SELECT r.currency, count(*)::int AS count, sum(r.amount) AS amount
      FROM "Gift" g
      JOIN "GiftRevision" r ON r."eventId" = g."eventId"
        AND r."giftId" = g.id AND r.id = g."effectiveRevisionId"
      WHERE g."eventId" = ${eventId}::uuid AND g.status = 'VERIFIED' AND g.type = 'CASH'
      GROUP BY r.currency
    )
    SELECT statement_timestamp() AS "snapshotAt", c.currency,
      coalesce(t.count, 0) AS "verifiedCount", coalesce(t.amount, 0::numeric) AS amount
    FROM unnest(enum_range(NULL::"GiftCurrency")) AS c(currency)
    LEFT JOIN totals t ON t.currency = c.currency
    ORDER BY c.currency
  `;
  const first = rows[0];
  if (!first || rows.length !== CURRENCY_CODES.length) throw new ServiceUnavailableException();
  return {
    eventId,
    snapshotAt: first.snapshotAt.toISOString(),
    totals: rows.map(({ currency, verifiedCount, amount }) => ({
      currency,
      verifiedCount,
      verifiedTotal: amount.toFixed(CURRENCY_POLICY[currency].decimals),
    })),
  };
}
