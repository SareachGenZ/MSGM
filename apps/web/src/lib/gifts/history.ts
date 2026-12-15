import {
  CORRECTION_STATUSES,
  CURRENCY_CODES,
  GIFT_DECISIONS,
  GIFT_STATUSES,
  GIFT_TYPES,
} from "@wgms/contracts";
import { z } from "zod";

const id = z.uuid();
const date = z.iso.datetime();
const currency = z.enum(CURRENCY_CODES);
const version = z.int().positive();
const revision = z.object({
  id,
  revisionNo: version,
  authorId: id,
  createdAt: date,
  categoryId: id.nullable(),
  description: z.string().nullable(),
  amount: z.string().nullable(),
  currency: currency.nullable(),
  estimateAmount: z.string().nullable(),
  estimateCurrency: currency.nullable(),
  correction: z
    .object({
      id,
      giftId: id,
      baseRevisionId: id,
      baseVersion: version,
      status: z.enum(CORRECTION_STATUSES),
      decisionId: id.nullable(),
      requestedBy: id,
      reason: z.string(),
      createdAt: date,
    })
    .nullable(),
  decisions: z.array(
    z.object({
      id,
      reviewerId: id,
      decision: z.enum(GIFT_DECISIONS),
      reason: z.string().nullable(),
      decidedAt: date,
    }),
  ),
});
export const historyPage = z.object({
  data: z.object({
    eventId: id,
    giftId: id,
    guestId: id,
    collectorId: id,
    collectedAt: date,
    reference: z.string(),
    type: z.enum(GIFT_TYPES),
    status: z.enum(GIFT_STATUSES),
    version,
    effectiveRevisionId: id.nullable(),
    revisions: z.array(revision),
  }),
  meta: z.object({
    nextCursor: id.nullable(),
    canRequest: z.boolean(),
    canReview: z.boolean(),
    categories: z.array(z.object({ id, name: z.string() })),
    allowedCurrencies: z.array(currency).min(1),
  }),
});
export type HistoryPage = z.infer<typeof historyPage>;

const receipt = z.object({ eventId: id, giftId: id, correctionId: id, version });
export const correctionReceipt = z.discriminatedUnion("status", [
  receipt.extend({ status: z.literal("PENDING"), proposedRevisionId: id }),
  receipt.extend({ status: z.enum(["APPROVED", "REJECTED"]), decisionId: id, decidedAt: date }),
]);
