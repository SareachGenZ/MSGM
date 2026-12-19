import { z } from "zod";
import { GIFT_STATUSES, GIFT_TYPES, CURRENCY_CODES } from "@wgms/contracts";

const id = z.uuid();
const count = z.int().nonnegative();
const money = z.string().regex(/^\d+(\.\d{2})?$/);
export const formats = ["CSV", "XLSX", "PDF"] as const;
export const groups = {
  event: "Wedding",
  date: "Collection date",
  collector: "Collector",
  category: "Gift category",
  guestCategory: "Guest category",
  guest: "Guest",
};
export const filters = z.strictObject({
  groupBy: z.enum(["event", "date", "collector", "category", "guestCategory", "guest"]).optional(),
  status: z.enum(GIFT_STATUSES).optional(),
  type: z.enum(GIFT_TYPES).optional(),
  currency: z.enum(CURRENCY_CODES).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  categoryId: id.optional(),
  guestCategoryId: id.optional(),
  guestId: id.optional(),
  collectorId: id.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});
export const querySchema = filters.extend({
  limit: z
    .string()
    .regex(/^(?:[1-9]\d?|100)$/)
    .optional(),
  offset: z
    .string()
    .regex(/^(0|[1-9]\d{0,6})$/)
    .optional(),
});
export const exportSchema = z.strictObject({
  format: z.enum(formats),
  reportType: z.literal("SUMMARY"),
  timezone: z.string().min(1).max(100),
  filters,
});
export const jobSchema = z.object({
  jobId: id,
  eventId: id,
  format: z.enum(formats),
  status: z.enum(["QUEUED", "RUNNING", "FAILED", "EXPIRED", "SUCCEEDED"]),
  errorCode: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  snapshotAt: z.iso.datetime().nullable(),
});
export const reportSchema = z.object({
  eventId: id,
  timezone: z.string().min(1),
  verifiedCount: count,
  verifiedCash: z.object({ USD: money, KHR: money }),
  nextOffset: count.nullable(),
  freshness: z.object({
    status: z.enum(["STALE", "UNCONFIRMED", "RECONCILED"]),
    checkedAt: z.iso.datetime(),
    lastGiftAppliedAt: z.iso.datetime().nullable(),
  }),
  rows: z.array(
    z.object({
      dimension: z.string().nullable(),
      status: z.enum(GIFT_STATUSES),
      type: z.enum(GIFT_TYPES),
      currency: z.enum(CURRENCY_CODES).nullable(),
      count,
      verifiedAmount: money.nullable(),
      estimateAmount: money.nullable(),
      unknownEstimates: count,
    }),
  ),
});
export type Report = z.infer<typeof reportSchema>;
export type Job = z.infer<typeof jobSchema>;
export type Filters = Record<string, string>;
export function amount(value: string) {
  const [whole, fraction] = value.split(".");
  return (whole ?? "").replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}
