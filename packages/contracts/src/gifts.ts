import type {
  CorrectionStatus,
  CurrencyCode,
  GiftDecisionAction,
  GiftStatus,
  GiftType,
} from "./constants.js";

export interface CreateCashGiftRequest {
  readonly guestId: string;
  readonly sessionId: string;
  readonly categoryId?: string | null;
  readonly type: "CASH";
  readonly amount: string;
  readonly currency: CurrencyCode;
  readonly collectedAt: string;
  readonly notes?: string;
}

export interface CreatePhysicalGiftRequest {
  readonly guestId: string;
  readonly sessionId: string;
  readonly categoryId?: string | null;
  readonly type: "PHYSICAL";
  readonly description: string;
  readonly estimateAmount?: string | null;
  readonly estimateCurrency?: CurrencyCode | null;
  readonly fileIds?: readonly string[];
  readonly collectedAt: string;
  readonly notes?: string;
}

export interface CreateOtherGiftRequest {
  readonly guestId: string;
  readonly sessionId: string;
  readonly categoryId?: string | null;
  readonly type: "OTHER";
  readonly description: string;
  readonly estimateAmount?: string | null;
  readonly estimateCurrency?: CurrencyCode | null;
  readonly collectedAt: string;
  readonly notes?: string;
}

export type CreateGiftRequest =
  CreateCashGiftRequest | CreatePhysicalGiftRequest | CreateOtherGiftRequest;

export type ResubmitGiftRequest = { expectedVersion: number } & (
  | Omit<CreateCashGiftRequest, "guestId" | "sessionId" | "collectedAt">
  | Omit<CreatePhysicalGiftRequest, "guestId" | "sessionId" | "collectedAt" | "fileIds">
  | Omit<CreateOtherGiftRequest, "guestId" | "sessionId" | "collectedAt">
);
export interface GiftResubmissionReceipt {
  readonly id: string;
  readonly eventId: string;
  readonly reference: string;
  readonly version: number;
  readonly status: "PENDING";
}
export interface GiftSummaryDto {
  readonly id: string;
  readonly eventId: string;
  readonly guestId: string;
  readonly sessionId: string;
  readonly categoryId: string | null;
  readonly reference: string;
  readonly status: GiftStatus;
  readonly version: number;
  readonly type: GiftType;
  readonly amount: string | null;
  readonly currency: CurrencyCode | null;
  readonly description: string | null;
  readonly estimateAmount: string | null;
  readonly estimateCurrency: CurrencyCode | null;
  readonly collectedAt: string;
  readonly createdAt: string;
}

export interface GiftHistoryRevision {
  id: string;
  revisionNo: number;
  authorId: string;
  createdAt: string;
  categoryId: string | null;
  description: string | null;
  amount: string | null;
  currency: CurrencyCode | null;
  estimateAmount: string | null;
  estimateCurrency: CurrencyCode | null;
  correction: (GiftCorrectionDto & { baseRevisionId: string; decisionId: string | null }) | null;
  decisions: Array<{
    id: string;
    reviewerId: string;
    decision: GiftDecisionAction;
    reason: string | null;
    decidedAt: string;
  }>;
}

export interface GiftHistoryDto {
  eventId: string;
  giftId: string;
  guestId: string;
  collectorId: string;
  collectedAt: string;
  reference: string;
  type: GiftType;
  status: GiftStatus;
  version: number;
  effectiveRevisionId: string | null;
  revisions: GiftHistoryRevision[];
}

export interface GiftFormOptions {
  eventId: string;
  active: boolean;
  allowedCurrencies: CurrencyCode[];
  sessions: { id: string; name: string }[];
  categories: { id: string; name: string; type: GiftType }[];
}

export type GiftCorrectionDecisionRequest = { readonly expectedVersion: number } & (
  | { readonly decision: "APPROVE"; readonly reason?: string | null }
  | { readonly decision: "REJECT"; readonly reason: string }
);

export interface GiftCorrectionDecisionReceipt {
  readonly eventId: string;
  readonly giftId: string;
  readonly correctionId: string;
  readonly decisionId: string;
  readonly status: "APPROVED" | "REJECTED";
  readonly version: number;
  readonly decidedAt: string;
}

export interface GiftCorrectionReceipt {
  readonly eventId: string;
  readonly giftId: string;
  readonly correctionId: string;
  readonly proposedRevisionId: string;
  readonly version: number;
  readonly status: "PENDING";
}

export const GIFT_DECISION_STATUS = {
  VERIFY: "VERIFIED",
  REJECT: "REJECTED",
  REQUEST_CORRECTION: "REQUIRES_CORRECTION",
} as const satisfies Record<GiftDecisionAction, GiftStatus>;

export interface GiftDecisionReceipt {
  readonly eventId: string;
  readonly giftId: string;
  readonly commandId: string;
  readonly version: number;
  readonly status: (typeof GIFT_DECISION_STATUS)[GiftDecisionAction];
  readonly decidedAt: string;
}

export interface GiftDecisionRequest {
  readonly expectedVersion: number;
  readonly decision: GiftDecisionAction;
  readonly reason: string | null;
}

export interface CreateGiftCorrectionRequest {
  readonly expectedVersion: number;
  readonly reason: string;
  readonly categoryId?: string | null;
  readonly amount?: string | null;
  readonly currency?: CurrencyCode | null;
  readonly description?: string | null;
  readonly estimateAmount?: string | null;
  readonly estimateCurrency?: CurrencyCode | null;
}

export interface GiftCorrectionDto {
  readonly id: string;
  readonly giftId: string;
  readonly baseVersion: number;
  readonly status: CorrectionStatus;
  readonly reason: string;
  readonly requestedBy: string;
  readonly createdAt: string;
}

export interface GiftReconciliationDto {
  readonly eventId: string;
  readonly snapshotAt: string;
  readonly totals: readonly {
    readonly currency: CurrencyCode;
    readonly verifiedCount: number;
    readonly verifiedTotal: string;
  }[];
}

export interface CurrencyTotalDto {
  readonly currency: CurrencyCode;
  readonly verifiedTotal: string;
  readonly pendingTotal: string;
  readonly rejectedTotal: string;
}

export interface ReportSummaryDto {
  readonly eventId: string;
  readonly generatedAt: string;
  readonly projectionFreshAsOf: string;
  readonly currencyTotals: readonly CurrencyTotalDto[];
  readonly physicalGiftCount: number;
  readonly physicalUnknownEstimateCount: number;
}
