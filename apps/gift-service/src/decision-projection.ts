import { CURRENCY_POLICY, type GiftProjectionEventPayload } from "@wgms/contracts";
import type { Gift, GiftRevision } from "../generated/prisma/index.js";

// Correction rejections project the previous approved revision, never the proposal.
export function decisionProjection(
  gift: Gift & { _count: { attachments: number } },
  revision: GiftRevision & { category: { name: string } | null },
  status: Gift["status"],
  version: number,
) {
  const { id: giftId, eventId } = gift;
  const { amount, currency, estimateAmount, estimateCurrency } = revision;
  return {
    giftId,
    eventIdScope: eventId,
    version,
    status,
    type: gift.type,
    categoryId: revision.categoryId,
    categoryNameSnapshot: revision.category?.name ?? null,
    effectiveAmount:
      status === "VERIFIED" && gift.type === "CASH" && amount && currency
        ? amount.toFixed(CURRENCY_POLICY[currency].decimals)
        : null,
    currency,
    estimateAmount:
      estimateAmount && estimateCurrency
        ? estimateAmount.toFixed(CURRENCY_POLICY[estimateCurrency].decimals)
        : null,
    estimateCurrency,
    guestId: gift.guestId,
    collectorId: gift.collectorId,
    collectedAt: gift.collectedAt.toISOString(),
    attachmentCount: gift._count.attachments,
  } satisfies GiftProjectionEventPayload;
}
