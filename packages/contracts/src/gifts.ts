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

export interface GiftFormOptions {
  eventId: string;
  active: boolean;
  allowedCurrencies: CurrencyCode[];
  sessions: { id: string; name: string }[];
  categories: { id: string; name: string; type: GiftType }[];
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
