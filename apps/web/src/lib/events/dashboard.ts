import { z } from "zod";
import { GIFT_STATUSES, GIFT_TYPES } from "@wgms/contracts";
import { statuses } from "./model";

const wedding = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(statuses),
  startsAt: z.iso.datetime(),
});
export type WeddingChoice = z.infer<typeof wedding>;
const page = z.object({
  data: z.array(wedding),
  meta: z.object({ nextCursor: z.uuid().nullish() }),
});
export async function loadWeddings(fetchPage: (after?: string) => Promise<unknown>) {
  const all = new Map<string, WeddingChoice>();
  let after: string | undefined;
  do {
    const { data, meta } = page.parse(await fetchPage(after));
    for (const item of data) all.set(item.id, item);
    const next = meta.nextCursor ?? undefined;
    if (after && next && next <= after) throw new Error("Invalid directory cursor");
    after = next;
  } while (after);
  const rank = (w: WeddingChoice) => (w.status === "ACTIVE" ? 0 : w.status === "UPCOMING" ? 1 : 2);
  return [...all.values()].sort(
    (a, b) => rank(a) - rank(b) || a.startsAt.localeCompare(b.startsAt),
  );
}

const count = z.int().nonnegative();
const cash = z.object({ USD: z.string().regex(/^\d+\.\d{2}$/), KHR: z.string().regex(/^\d+$/) });
const totals = z.object({
  records: count,
  cash: count,
  physical: count,
  verified: count,
  awaitingVerification: count,
  verifiedCash: cash.optional(),
});
const gift = z.object({ giftId: z.uuid(), status: z.enum(GIFT_STATUSES) });
const gifts = totals
  .extend({
    trend: z.array(totals.extend({ date: z.iso.date() })),
    recentCollections: z.array(
      gift.extend({ type: z.enum(GIFT_TYPES), collectedAt: z.iso.datetime() }),
    ),
    recentActivity: z.array(gift.extend({ appliedAt: z.iso.datetime() })),
    freshness: z.object({
      status: z.literal("UNCONFIRMED"),
      lastGiftAppliedAt: z.iso.datetime().nullable(),
    }),
  })
  .refine((g) => g.trend.every((day) => !!day.verifiedCash === !!g.verifiedCash));
export const dashboardSchema = z.object({
  eventId: z.uuid(),
  timezone: z.string().min(1),
  checkedAt: z.iso.datetime(),
  guests: z
    .object({ eventId: z.uuid(), registered: count, confirmed: count, pendingRsvps: count })
    .optional(),
  gifts: gifts.optional(),
});
export type Metrics = z.infer<typeof dashboardSchema>;
export type Gifts = NonNullable<Metrics["gifts"]>;
export type Unit = "records" | "USD" | "KHR";
export function series(g: Gifts, unit: Unit) {
  const rows = g.trend.map((day) => {
    const value = unit === "records" ? String(day.records) : day.verifiedCash?.[unit];
    if (value === undefined) throw new Error("Unavailable currency");
    return { date: day.date, value, units: BigInt(value.replace(".", "")) };
  });
  const max = rows.reduce((high, r) => (r.units > high ? r.units : high), 1n);
  return rows.map(({ date, value, units }) => ({
    date,
    value,
    width: Number((units * 10000n) / max) / 100,
  }));
}
