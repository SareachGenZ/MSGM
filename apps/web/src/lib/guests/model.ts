import { z } from "zod";

export const EXPECTED_ATTENDANCE_VALUES = ["PENDING", "ACCEPTED", "DECLINED", "MAYBE"] as const;
export type ExpectedAttendance = (typeof EXPECTED_ATTENDANCE_VALUES)[number];

export const ACTUAL_ATTENDANCE_VALUES = ["UNKNOWN", "ATTENDED", "NO_SHOW"] as const;
export type ActualAttendance = (typeof ACTUAL_ATTENDANCE_VALUES)[number];

export const GUEST_SORT_VALUES = ["createdAt_desc", "name_asc"] as const;
export type GuestSort = (typeof GUEST_SORT_VALUES)[number];

export const GUEST_IMPORT_POLICIES = ["PARTIAL_SUCCESS", "ALL_OR_NOTHING"] as const;
export type GuestImportPolicy = (typeof GUEST_IMPORT_POLICIES)[number];

export const MAX_CSV_CLIENT_BYTES = 1_048_576;

export const expectedAttendanceLabels: Record<ExpectedAttendance, string> = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  MAYBE: "Maybe",
};

export const actualAttendanceLabels: Record<ActualAttendance, string> = {
  UNKNOWN: "Not recorded",
  ATTENDED: "Attended",
  NO_SHOW: "No-show",
};

export interface GuestGroupTag {
  readonly id: string;
  readonly name: string;
}

export interface GuestItem {
  readonly id: string;
  readonly eventId: string;
  readonly name: string;
  readonly normalizedName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly relationship: string | null;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly groups: readonly GuestGroupTag[];
  readonly companionCount: number;
  readonly expectedAttendanceStatus: ExpectedAttendance;
  readonly actualAttendanceCount: number | null;
  readonly actualAttendanceStatus: ActualAttendance;
  readonly notes: string | null;
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DuplicateGuestHint {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly matchReasons: readonly ("NAME" | "PHONE" | "EMAIL")[];
}

export interface GuestCategoryItem {
  readonly id: string;
  readonly eventId: string;
  readonly name: string;
  readonly normalizedName: string;
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GuestGroupItem {
  readonly id: string;
  readonly eventId: string;
  readonly name: string;
  readonly normalizedName: string;
  readonly description: string | null;
  readonly memberCount: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GuestGroupMemberItem {
  readonly id: string;
  readonly eventId: string;
  readonly groupId: string;
  readonly guestId: string;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly archivedAt: string | null;
  readonly createdAt: string;
}

export interface GuestImportJobItem {
  readonly id: string;
  readonly eventId: string;
  readonly fileId: string | null;
  readonly actorId: string;
  readonly originalFileName: string | null;
  readonly policy: GuestImportPolicy;
  readonly status: "PENDING" | "COMPLETED" | "PARTIAL_SUCCESS" | "FAILED";
  readonly rowCounts: {
    readonly total: number;
    readonly imported: number;
    readonly invalid: number;
    readonly skipped: number;
  };
  readonly duplicateHintCount: number;
  readonly failureCode: string | null;
  readonly completedAt: string | null;
  readonly createdAt: string;
}

export interface GuestImportRowErrorItem {
  readonly id: string;
  readonly rowNumber: number;
  readonly outcome: "IMPORTED" | "FAILED" | "SKIPPED";
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly fieldErrors: readonly { readonly field: string; readonly message: string }[];
  readonly guestId: string | null;
  readonly duplicateHintsCount: number;
}

export interface GuestCsvPreviewData {
  readonly fileId: string | null;
  readonly originalFileName: string | null;
  readonly defaultPolicy: GuestImportPolicy;
  readonly headers: readonly string[];
  readonly rowCounts: {
    readonly total: number;
    readonly valid: number;
    readonly invalid: number;
  };
  readonly duplicateHintCount: number;
  readonly rows: readonly {
    readonly rowNumber: number;
    readonly valid: boolean;
    readonly guest: {
      readonly name: string;
      readonly phone: string | null;
      readonly email: string | null;
      readonly categoryName: string | null;
      readonly companionCount: number;
      readonly expectedAttendanceStatus: ExpectedAttendance;
    } | null;
    readonly errorCode: string | null;
    readonly errorMessage: string | null;
    readonly fieldErrors: readonly { readonly field: string; readonly message: string }[];
    readonly duplicateHints: readonly {
      readonly existingGuestId: string | null;
      readonly batchRowNumber: number | null;
      readonly name: string;
      readonly phone: string | null;
      readonly email: string | null;
      readonly matchReasons: readonly string[];
    }[];
  }[];
  readonly rowsTruncated: boolean;
}

export interface GuestContextAccess {
  readonly eventId: string;
  readonly title: string;
  readonly status: "DRAFT" | "UPCOMING" | "ACTIVE" | "COMPLETED" | "ARCHIVED" | "CANCELLED";
  readonly locked: boolean;
  readonly permissions: {
    readonly canRead: boolean;
    readonly canWrite: boolean;
    readonly canArchive: boolean;
    readonly canImport: boolean;
    readonly canManageGroups: boolean;
    readonly canExport: boolean;
  };
}

export interface GuestFilterState {
  readonly q: string;
  readonly categoryId: string;
  readonly groupId: string;
  readonly expectedAttendanceStatus: ExpectedAttendance | "";
  readonly actualAttendanceStatus: ActualAttendance | "";
  readonly includeArchived: boolean;
  readonly sort: GuestSort;
  readonly cursor?: string;
}

export const defaultGuestFilterState: GuestFilterState = {
  q: "",
  categoryId: "",
  groupId: "",
  expectedAttendanceStatus: "",
  actualAttendanceStatus: "",
  includeArchived: false,
  sort: "createdAt_desc",
};

const noControlNull = (value: string) => !value.includes("\0");

export const guestFormSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Guest name is required")
    .max(160)
    .refine(noControlNull, "Invalid character"),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine(
      (v) => v === "" || (v.length >= 3 && /^[+0-9()\-.\s]+$/.test(v)),
      "Enter 3-40 valid phone characters",
    )
    .refine(noControlNull, "Invalid character"),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address"),
  address: z.string().trim().max(300).refine(noControlNull, "Invalid character"),
  relationship: z.string().trim().max(120).refine(noControlNull, "Invalid character"),
  categoryId: z
    .string()
    .trim()
    .refine((v) => v === "" || z.uuid().safeParse(v).success, "Invalid category"),
  companionCount: z.coerce.number().int().min(0, "Minimum 0").max(50, "Maximum 50"),
  expectedAttendanceStatus: z.enum(EXPECTED_ATTENDANCE_VALUES),
  actualAttendanceStatus: z.enum(ACTUAL_ATTENDANCE_VALUES),
  actualAttendanceCount: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 0 && Number(v) <= 50),
      "Enter whole number 0-50",
    ),
  notes: z.string().trim().max(1000).refine(noControlNull, "Invalid character"),
});

export type GuestFormValues = z.infer<typeof guestFormSchema>;

export const categoryNameSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Category name is required")
    .max(120)
    .refine(noControlNull, "Invalid character"),
});

export const groupFormSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Group name is required")
    .max(120)
    .refine(noControlNull, "Invalid character"),
  description: z.string().trim().max(500).refine(noControlNull, "Invalid character"),
});

export function buildGuestFilterQueryString(filters: GuestFilterState): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.groupId) params.set("groupId", filters.groupId);
  if (filters.expectedAttendanceStatus) {
    params.set("expectedAttendanceStatus", filters.expectedAttendanceStatus);
  }
  if (filters.actualAttendanceStatus) {
    params.set("actualAttendanceStatus", filters.actualAttendanceStatus);
  }
  if (filters.includeArchived) params.set("includeArchived", "true");
  params.set("sort", filters.sort);
  if (filters.cursor) params.set("cursor", filters.cursor);
  return params.toString();
}
