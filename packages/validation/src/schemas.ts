import {
  CURRENCY_CODES,
  FILE_AND_RETENTION_POLICY,
  GIFT_DECISIONS,
  PAGINATION_DEFAULTS,
  UPLOAD_ALLOWED_MIME_TYPES,
} from "@wgms/contracts";
import { z } from "zod";
import { validateCurrencyAmount } from "./money.js";

export const uuidSchema = z.string().uuid();

export const isoUtcTimestampSchema = z
  .string()
  .datetime({ offset: true })
  .refine((v) => v.endsWith("Z"), "Timestamp must be UTC ISO 8601 ending in Z");

export const currencyCodeSchema = z.enum(CURRENCY_CODES);

export const idempotencyKeySchema = z.string().uuid();

export const correctionProposalSchema = z.strictObject({
  expectedVersion: z.int().positive().max(2147483646),
  reason: z.string().trim().min(1).max(500),
  categoryId: z.uuid().nullable().optional(),
  amount: z.string().optional(),
  currency: currencyCodeSchema.optional(),
  description: z.string().optional(),
  estimateAmount: z.string().nullable().optional(),
  estimateCurrency: currencyCodeSchema.nullable().optional(),
});

export const correctionDecisionSchema = z.strictObject({
  expectedVersion: z.int().positive().max(2147483646),
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().min(1).max(500).nullish(),
});

export const cursorPaginationQuerySchema = z
  .object({
    cursor: z.string().min(1).max(256).optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.maxLimit)
      .default(PAGINATION_DEFAULTS.defaultLimit),
  })
  .strict();

function canonicalAmount(
  amount: string,
  currency: (typeof CURRENCY_CODES)[number],
  ctx: z.RefinementCtx,
  path: (string | number)[],
) {
  const result = validateCurrencyAmount(amount, currency);
  if (!result.ok) {
    ctx.addIssue({
      code: "custom",
      message: result.message,
      path,
    });
    return z.NEVER;
  }
  return result.canonical;
}

export const createCashGiftSchema = z
  .object({
    guestId: uuidSchema,
    sessionId: uuidSchema,
    categoryId: uuidSchema.nullable().optional(),
    type: z.literal("CASH"),
    amount: z.string().min(1),
    currency: currencyCodeSchema,
    collectedAt: isoUtcTimestampSchema,
    notes: z.string().max(1000).optional(),
  })
  .strict()
  .transform((data, ctx) => ({
    ...data,
    amount: canonicalAmount(data.amount, data.currency, ctx, ["amount"]),
  }));

const nonCashGiftBase = {
  guestId: uuidSchema,
  sessionId: uuidSchema,
  categoryId: uuidSchema.nullable().optional(),
  description: z.string().trim().min(1, "Description is required").max(500),
  estimateAmount: z.string().min(1).nullable().optional(),
  estimateCurrency: currencyCodeSchema.nullable().optional(),
  collectedAt: isoUtcTimestampSchema,
  notes: z.string().max(1000).optional(),
};

function normalizeEstimate<
  T extends {
    estimateAmount?: string | null;
    estimateCurrency?: (typeof CURRENCY_CODES)[number] | null;
  },
>(data: T, ctx: z.RefinementCtx): T {
  const hasAmount = data.estimateAmount !== undefined && data.estimateAmount !== null;
  const hasCurrency = data.estimateCurrency !== undefined && data.estimateCurrency !== null;
  if (hasAmount !== hasCurrency) {
    ctx.addIssue({
      code: "custom",
      message: "estimateAmount and estimateCurrency must both be provided or both null/omitted",
      path: [hasAmount ? "estimateCurrency" : "estimateAmount"],
    });
    return z.NEVER;
  }
  if (data.estimateAmount == null || data.estimateCurrency == null) return data;
  return {
    ...data,
    estimateAmount: canonicalAmount(data.estimateAmount, data.estimateCurrency, ctx, [
      "estimateAmount",
    ]),
  };
}

export const createPhysicalGiftSchema = z
  .object({
    ...nonCashGiftBase,
    type: z.literal("PHYSICAL"),
    fileIds: z.array(uuidSchema).max(10).optional(),
  })
  .strict()
  .transform(normalizeEstimate);

export const createOtherGiftSchema = z
  .object({
    ...nonCashGiftBase,
    type: z.literal("OTHER"),
  })
  .strict()
  .transform(normalizeEstimate);

export const createGiftRequestSchema = z.discriminatedUnion("type", [
  createCashGiftSchema,
  createPhysicalGiftSchema,
  createOtherGiftSchema,
]);

/** Pass the current event settings from the service, never from the request body. */
export function giftRequestForCurrencies(allowed: readonly (typeof CURRENCY_CODES)[number][]) {
  return createGiftRequestSchema.superRefine((gift, ctx) => {
    const currency = gift.type === "CASH" ? gift.currency : gift.estimateCurrency;
    if (currency != null && !allowed.includes(currency)) {
      ctx.addIssue({
        code: "custom",
        path: [gift.type === "CASH" ? "currency" : "estimateCurrency"],
        message: "Currency is not enabled for this wedding",
      });
    }
  });
}

export const giftDecisionRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1).max(2147483646),
    decision: z.enum(GIFT_DECISIONS),
    reason: z.string().trim().max(500).nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision !== "VERIFY" && (!data.reason || data.reason.length === 0)) {
      ctx.addIssue({
        code: "custom",
        message: "Reason is required when rejecting or requesting correction",
        path: ["reason"],
      });
    }
  });

export const uploadIntentRequestSchema = z
  .object({
    ownerType: z.enum(["WEDDING_EVENT", "GIFT", "GUEST_IMPORT", "REPORT_EXPORT"]),
    ownerId: uuidSchema.nullable().optional(),
    mimeType: z.enum(UPLOAD_ALLOWED_MIME_TYPES),
    sizeBytes: z.number().int().min(1).max(FILE_AND_RETENTION_POLICY.maxUploadBytes),
    checksumSha256: z.string().regex(/^[a-f0-9]{64}$/i, "SHA-256 hex checksum required"),
  })
  .strict();
