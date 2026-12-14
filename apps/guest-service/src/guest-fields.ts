import { z } from "zod";
import { ActualAttendanceStatus, ExpectedAttendanceStatus } from "../generated/prisma/index.js";

const noControlNull = (value: string) => !value.includes("\0");

export function boundedText(max: number) {
  return z.string().trim().min(1).max(max).refine(noControlNull, "Invalid character");
}

export const phoneSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[+0-9()\-.\s]+$/, "Invalid phone format")
  .refine(noControlNull, "Invalid character");

export const emailSchema = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());

export const MAX_CSV_IMPORT_BYTES = 1_048_576;
export const MAX_CSV_IMPORT_ROWS = 5_000;
export const MAX_CSV_COLUMNS = 32;

export function normalizeGuestName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizePhoneComparable(phone: string): string {
  return phone.replace(/[\s().-]+/g, "");
}

export const expectedVersionSchema = z.int().positive().max(2_147_483_646);

export const guestSortFields = ["createdAt_desc", "name_asc"] as const;
export type GuestSortField = (typeof guestSortFields)[number];

const mutableFields = {
  name: boundedText(160),
  phone: phoneSchema.nullable().optional(),
  email: emailSchema.nullable().optional(),
  address: boundedText(300).nullable().optional(),
  relationship: boundedText(120).nullable().optional(),
  categoryId: z.uuid().nullable().optional(),
  companionCount: z.int().min(0).max(50).optional(),
  expectedAttendanceStatus: z.enum(ExpectedAttendanceStatus).optional(),
  actualAttendanceCount: z.int().min(0).max(50).nullable().optional(),
  actualAttendanceStatus: z.enum(ActualAttendanceStatus).optional(),
  notes: boundedText(1000).nullable().optional(),
};

export const createGuestSchema = z.strictObject({
  ...mutableFields,
  companionCount: z.int().min(0).max(50).default(0),
  expectedAttendanceStatus: z.enum(ExpectedAttendanceStatus).default("PENDING"),
  actualAttendanceStatus: z.enum(ActualAttendanceStatus).default("UNKNOWN"),
});

export const updateGuestSchema = z
  .strictObject({
    expectedVersion: expectedVersionSchema,
    ...mutableFields,
    name: boundedText(160).optional(),
  })
  .refine((value) => Object.keys(value).length > 1, "At least one field change is required");

export const archiveGuestSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
});

const guestListFilterFields = {
  q: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  groupId: z.uuid().optional(),
  expectedAttendanceStatus: z.enum(ExpectedAttendanceStatus).optional(),
  actualAttendanceStatus: z.enum(ActualAttendanceStatus).optional(),
  includeArchived: z.enum(["true", "false"]).optional().default("false"),
  sort: z.enum(guestSortFields).optional().default("createdAt_desc"),
};

export const listGuestsQuerySchema = z.strictObject({
  ...guestListFilterFields,
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(512).optional(),
});

export const exportGuestsQuerySchema = z.strictObject({
  ...guestListFilterFields,
  format: z.enum(["csv"]).optional().default("csv"),
});

export const duplicateHintsQuerySchema = z
  .strictObject({
    name: z.string().trim().max(160).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().max(254).optional(),
    excludeGuestId: z.uuid().optional(),
  })
  .refine(
    (q) =>
      (q.name !== undefined && q.name.length > 0) ||
      (q.phone !== undefined && q.phone.length > 0) ||
      (q.email !== undefined && q.email.length > 0),
    "At least one search field is required",
  );

export const createCategorySchema = z.strictObject({
  name: boundedText(120),
});

export const updateCategorySchema = z
  .strictObject({
    expectedVersion: expectedVersionSchema,
    name: boundedText(120).optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (value) => value.name !== undefined || value.archived !== undefined,
    "At least one category change is required",
  );

export const deleteTaxonomySchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
});

export const listCategoriesQuerySchema = z.strictObject({
  includeArchived: z.enum(["true", "false"]).optional().default("false"),
});

export const createGroupSchema = z.strictObject({
  name: boundedText(120),
  description: boundedText(500).nullable().optional(),
});

export const updateGroupSchema = z
  .strictObject({
    expectedVersion: expectedVersionSchema,
    name: boundedText(120).optional(),
    description: boundedText(500).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 1, "At least one group change is required");

export const listGroupsQuerySchema = z.strictObject({
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(512).optional(),
});

const createdAtCursorSchema = z.strictObject({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

const nameCursorSchema = z.strictObject({
  sort: z.literal("name_asc"),
  normalizedName: z.string().min(1).max(200),
  id: z.uuid(),
});

const importRowCursorSchema = z.strictObject({
  rowNumber: z.int().min(1).max(1_000_000),
});

export const guestImportPolicies = ["PARTIAL_SUCCESS", "ALL_OR_NOTHING"] as const;
export const importErrorOutcomes = ["ALL_ERRORS", "FAILED", "SKIPPED", "IMPORTED"] as const;

const csvSourceRefine = (value: { fileId?: string; csvContent?: string }, ctx: z.RefinementCtx) => {
  const hasFileId = value.fileId !== undefined;
  const hasCsv = value.csvContent !== undefined;
  if (hasFileId === hasCsv) {
    ctx.addIssue({
      code: "custom",
      message: "Provide either fileId or csvContent, not both or neither",
      path: [hasFileId ? "csvContent" : "fileId"],
    });
  }
  if (
    value.csvContent !== undefined &&
    Buffer.byteLength(value.csvContent, "utf8") > MAX_CSV_IMPORT_BYTES
  ) {
    ctx.addIssue({
      code: "custom",
      message: "CSV content exceeds 1 MiB import limit",
      path: ["csvContent"],
    });
  }
};

export const guestImportPreviewSchema = z
  .strictObject({
    fileId: z.uuid().optional(),
    csvContent: z
      .string()
      .min(1)
      .max(MAX_CSV_IMPORT_BYTES)
      .refine(noControlNull, "Invalid NUL byte")
      .optional(),
    originalFileName: boundedText(180).optional(),
  })
  .superRefine(csvSourceRefine);

export const createGuestImportSchema = z
  .strictObject({
    fileId: z.uuid().optional(),
    csvContent: z
      .string()
      .min(1)
      .max(MAX_CSV_IMPORT_BYTES)
      .refine(noControlNull, "Invalid NUL byte")
      .optional(),
    originalFileName: boundedText(180).optional(),
    policy: z.enum(guestImportPolicies).default("PARTIAL_SUCCESS"),
  })
  .superRefine(csvSourceRefine);

export const listGuestImportsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(512).optional(),
});

export const listImportErrorsQuerySchema = z.strictObject({
  outcome: z.enum(importErrorOutcomes).optional().default("ALL_ERRORS"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().trim().min(1).max(128).optional(),
});

export function encodeGuestCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString(
    "base64url",
  );
}

export function decodeGuestCursor(raw: string): { createdAt: Date; id: string } | null {
  try {
    const json = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    const parsed = createdAtCursorSchema.safeParse(json);
    if (!parsed.success) return null;
    const date = new Date(parsed.data.createdAt);
    if (!Number.isFinite(date.getTime())) return null;
    return { createdAt: date, id: parsed.data.id };
  } catch {
    return null;
  }
}

export function encodeGuestNameCursor(normalizedName: string, id: string): string {
  return Buffer.from(JSON.stringify({ sort: "name_asc", normalizedName, id }), "utf8").toString(
    "base64url",
  );
}

export function decodeGuestNameCursor(raw: string): { normalizedName: string; id: string } | null {
  try {
    const json = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    const parsed = nameCursorSchema.safeParse(json);
    if (!parsed.success) return null;
    return { normalizedName: parsed.data.normalizedName, id: parsed.data.id };
  } catch {
    return null;
  }
}

export function encodeImportRowCursor(rowNumber: number): string {
  return Buffer.from(JSON.stringify({ rowNumber }), "utf8").toString("base64url");
}

export function decodeImportRowCursor(raw: string): { rowNumber: number } | null {
  try {
    const json = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    const parsed = importRowCursorSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
