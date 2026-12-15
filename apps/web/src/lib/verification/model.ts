import {
  CURRENCY_CODES,
  GIFT_DECISION_STATUS,
  GIFT_TYPES,
  type GIFT_STATUSES,
  type GiftDecisionAction,
  type GiftDecisionReceipt,
  type GiftDecisionRequest,
} from "@wgms/contracts";
import { z } from "zod";
import type { Gift } from "@/lib/gifts/model";

export const reviewQueueItem = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  guestId: z.uuid(),
  sessionId: z.uuid(),
  categoryId: z.uuid().nullable(),
  reference: z.string().min(1),
  status: z.literal("PENDING"),
  version: z.int().positive(),
  type: z.enum(GIFT_TYPES),
  categoryName: z.string().nullable().optional(),
  description: z.string().nullable(),
  amount: z.string().nullable(),
  currency: z.enum(CURRENCY_CODES).nullable(),
  estimateAmount: z.string().nullable(),
  estimateCurrency: z.enum(CURRENCY_CODES).nullable(),
  collectedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

export const reviewQueueMeta = z.object({
  hasMore: z.boolean(),
  nextCursor: z.uuid().nullable(),
  canSubmit: z.boolean().optional(),
});

export const decisionReceipt = z.object({
  eventId: z.uuid(),
  giftId: z.uuid(),
  commandId: z.uuid(),
  version: z.int().positive(),
  status: z.enum(["VERIFIED", "REJECTED", "REQUIRES_CORRECTION"] as const),
  decidedAt: z.iso.datetime(),
});

export type ReviewQueuePage = {
  data: Gift[];
  meta: z.infer<typeof reviewQueueMeta>;
};

export type DecisionAttempt = {
  key: string;
  giftId: string;
  body: GiftDecisionRequest;
};

export function matchesDecisionReceipt(
  value: unknown,
  eventId: string,
  giftId: string,
  body: GiftDecisionRequest,
): value is GiftDecisionReceipt {
  const parsed = decisionReceipt.safeParse(value);
  if (!parsed.success) return false;
  const r = parsed.data;
  return (
    r.eventId.toLowerCase() === eventId.toLowerCase() &&
    r.giftId.toLowerCase() === giftId.toLowerCase() &&
    r.version === body.expectedVersion + 1 &&
    r.status === GIFT_DECISION_STATUS[body.decision]
  );
}

export function verificationRoute(method: string, parts: string[]) {
  const [root, giftId, action] = parts;
  if (method === "GET" && parts.length === 1 && root === "queue") {
    return { kind: "queue" } as const;
  }
  if (
    method === "POST" &&
    parts.length === 3 &&
    root === "gifts" &&
    action === "decisions" &&
    giftId !== undefined &&
    z.uuid().safeParse(giftId).success
  ) {
    return { kind: "decide", giftId: giftId.toLowerCase() } as const;
  }
  return undefined;
}

export const DECISION_LABELS: Record<GiftDecisionAction, string> = {
  VERIFY: "Verify gift",
  REQUEST_CORRECTION: "Request correction",
  REJECT: "Reject gift",
};

export const GIFT_STATUS_LABELS: Record<(typeof GIFT_STATUSES)[number], string> = {
  PENDING: "Pending",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
  REQUIRES_CORRECTION: "Requires correction",
};
