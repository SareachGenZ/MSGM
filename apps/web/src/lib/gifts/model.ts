import type { CreateGiftRequest, GiftSummaryDto } from "@wgms/contracts";
import { z } from "zod";
export type Gift = GiftSummaryDto & { categoryName?: string | null };
export type GiftPage = {
  data: Gift[];
  meta: { nextCursor: string | null; canSubmit: boolean; pendingCorrectionGiftIds?: string[] };
};
export type Attempt = { key: string; body: CreateGiftRequest };
export function matchesReceipt(
  value: unknown,
  eventId: string,
  body: CreateGiftRequest,
): value is Gift {
  const r = value as Gift;
  return (
    !!r &&
    z.uuid().safeParse(r.id).success &&
    typeof r.reference === "string" &&
    !!r.reference.trim() &&
    r.eventId === eventId &&
    r.guestId === body.guestId &&
    r.sessionId === body.sessionId &&
    r.categoryId === (body.categoryId ?? null) &&
    r.type === body.type &&
    r.status === "PENDING" &&
    r.version === 1 &&
    r.collectedAt === body.collectedAt &&
    (body.type === "CASH"
      ? r.amount === body.amount && r.currency === body.currency
      : r.description === body.description &&
        r.estimateAmount === (body.estimateAmount ?? null) &&
        r.estimateCurrency === (body.estimateCurrency ?? null))
  );
}
export function giftValue(gift: Gift) {
  if (gift.type === "CASH") return gift.amount + " " + gift.currency;
  return gift.estimateAmount
    ? gift.estimateAmount + " " + gift.estimateCurrency + " estimate"
    : "No estimate";
}
