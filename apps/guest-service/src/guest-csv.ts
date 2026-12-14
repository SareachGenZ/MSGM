import { UnprocessableEntityException } from "@nestjs/common";
import { sanitizeSpreadsheetCell } from "@wgms/validation";
import { ActualAttendanceStatus, ExpectedAttendanceStatus } from "../generated/prisma/index.js";
import {
  MAX_CSV_COLUMNS,
  MAX_CSV_IMPORT_BYTES,
  MAX_CSV_IMPORT_ROWS,
  boundedText,
  emailSchema,
  normalizeGuestName,
  normalizePhoneComparable,
  phoneSchema,
} from "./guest-fields.js";
import type { DuplicateMatchReason, GuestView } from "./guest.service.js";

export type CanonicalGuestCsvField =
  | "name"
  | "phone"
  | "email"
  | "address"
  | "relationship"
  | "categoryName"
  | "companionCount"
  | "expectedAttendanceStatus"
  | "actualAttendanceStatus"
  | "actualAttendanceCount"
  | "notes";

const CSV_HEADER_ALIASES: Readonly<Record<string, CanonicalGuestCsvField>> = {
  name: "name",
  fullname: "name",
  guestname: "name",
  phone: "phone",
  phonenumber: "phone",
  mobile: "phone",
  email: "email",
  emailaddress: "email",
  address: "address",
  relationship: "relationship",
  category: "categoryName",
  categoryname: "categoryName",
  companioncount: "companionCount",
  companions: "companionCount",
  expectedattendancestatus: "expectedAttendanceStatus",
  expectedattendance: "expectedAttendanceStatus",
  rsvp: "expectedAttendanceStatus",
  actualattendancestatus: "actualAttendanceStatus",
  actualattendance: "actualAttendanceStatus",
  actualattendancecount: "actualAttendanceCount",
  notes: "notes",
};

interface RawCsvRecord {
  readonly rowNumber: number;
  readonly cells: string[];
}

export interface ParsedGuestCsvDocument {
  readonly headers: readonly CanonicalGuestCsvField[];
  readonly rows: readonly {
    readonly rowNumber: number;
    readonly columnCount: number;
    readonly values: Partial<Record<CanonicalGuestCsvField, string>>;
  }[];
}

export interface CsvRowFieldError {
  readonly field: string;
  readonly message: string;
}

export interface ValidatedGuestImportData {
  readonly name: string;
  readonly normalizedName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly relationship: string | null;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly companionCount: number;
  readonly expectedAttendanceStatus: ExpectedAttendanceStatus;
  readonly actualAttendanceStatus: ActualAttendanceStatus;
  readonly actualAttendanceCount: number | null;
  readonly notes: string | null;
}

export interface ImportDuplicateCandidateHint {
  readonly existingGuestId: string | null;
  readonly batchRowNumber: number | null;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly matchReasons: readonly DuplicateMatchReason[];
}

export interface ValidatedCsvRowResult {
  readonly rowNumber: number;
  readonly valid: boolean;
  readonly guest: ValidatedGuestImportData | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly fieldErrors: readonly CsvRowFieldError[];
  readonly duplicateHints: readonly ImportDuplicateCandidateHint[];
}

export interface GuestDuplicateIndexEntry {
  readonly existingGuestId: string | null;
  readonly batchRowNumber: number | null;
  readonly name: string;
  readonly normalizedName: string;
  readonly phone: string | null;
  readonly comparablePhone: string | null;
  readonly email: string | null;
}

export function buildGuestDuplicateIndex(
  existingGuests: readonly {
    readonly id: string;
    readonly name: string;
    readonly normalizedName: string;
    readonly phone: string | null;
    readonly email: string | null;
  }[],
) {
  const byName = new Map<string, GuestDuplicateIndexEntry[]>();
  const byPhone = new Map<string, GuestDuplicateIndexEntry[]>();
  const byEmail = new Map<string, GuestDuplicateIndexEntry[]>();

  const add = (entry: GuestDuplicateIndexEntry) => {
    const pushMap = (map: Map<string, GuestDuplicateIndexEntry[]>, key: string | null) => {
      if (!key) return;
      const list = map.get(key);
      if (list) {
        list.push(entry);
      } else {
        map.set(key, [entry]);
      }
    };
    pushMap(byName, entry.normalizedName || null);
    pushMap(byPhone, entry.comparablePhone);
    pushMap(byEmail, entry.email);
  };

  for (const guest of existingGuests) {
    const phoneDigits = guest.phone ? normalizePhoneComparable(guest.phone) : "";
    add({
      existingGuestId: guest.id,
      batchRowNumber: null,
      name: guest.name,
      normalizedName: guest.normalizedName,
      phone: guest.phone,
      comparablePhone: phoneDigits.length >= 3 ? phoneDigits : null,
      email: guest.email ? guest.email.toLowerCase() : null,
    });
  }

  return {
    findAndIndexRow(
      rowNumber: number,
      guest: ValidatedGuestImportData,
      trackInBatch: boolean,
    ): ImportDuplicateCandidateHint[] {
      const candidates = new Map<
        string,
        { entry: GuestDuplicateIndexEntry; reasons: Set<DuplicateMatchReason> }
      >();
      const collect = (
        map: Map<string, GuestDuplicateIndexEntry[]>,
        key: string | null,
        reason: DuplicateMatchReason,
      ) => {
        if (!key) return;
        for (const entry of map.get(key) ?? []) {
          const mapKey = entry.existingGuestId ?? `batch:${entry.batchRowNumber}`;
          const existing = candidates.get(mapKey);
          if (existing) {
            existing.reasons.add(reason);
          } else {
            candidates.set(mapKey, { entry, reasons: new Set([reason]) });
          }
        }
      };

      const comparablePhone = guest.phone ? normalizePhoneComparable(guest.phone) : "";
      const phoneKey = comparablePhone.length >= 3 ? comparablePhone : null;
      const emailKey = guest.email ? guest.email.toLowerCase() : null;

      collect(byName, guest.normalizedName, "NAME");
      collect(byPhone, phoneKey, "PHONE");
      collect(byEmail, emailKey, "EMAIL");

      if (trackInBatch) {
        add({
          existingGuestId: null,
          batchRowNumber: rowNumber,
          name: guest.name,
          normalizedName: guest.normalizedName,
          phone: guest.phone,
          comparablePhone: phoneKey,
          email: emailKey,
        });
      }

      return [...candidates.values()].slice(0, 5).map(({ entry, reasons }) => ({
        existingGuestId: entry.existingGuestId,
        batchRowNumber: entry.batchRowNumber,
        name: entry.name,
        phone: entry.phone,
        email: entry.email,
        matchReasons: [...reasons],
      }));
    },
  };
}

function parseRfc4180Records(rawInput: string): RawCsvRecord[] {
  if (rawInput.includes("\0")) {
    throw new UnprocessableEntityException("CSV contains invalid NUL bytes");
  }
  if (Buffer.byteLength(rawInput, "utf8") > MAX_CSV_IMPORT_BYTES) {
    throw new UnprocessableEntityException("CSV exceeds 1 MiB import limit");
  }

  const input = rawInput.startsWith("\uFEFF") ? rawInput.slice(1) : rawInput;
  const records: RawCsvRecord[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  let currentLine = 1;
  let rowStartLine = 1;

  const pushRow = () => {
    row.push(field);
    const hasNonWhitespaceCell = row.some((cell) => cell.trim().length > 0);
    if (hasNonWhitespaceCell) {
      records.push({ rowNumber: rowStartLine, cells: row });
    }
    row = [];
    field = "";
    fieldStarted = false;
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i);

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\r") {
          if (input[i + 1] === "\n") {
            field += "\n";
            i += 1;
          } else {
            field += "\n";
          }
          currentLine += 1;
        } else {
          if (ch === "\n") {
            currentLine += 1;
          }
          field += ch;
        }
      }
      continue;
    }

    if (ch === '"') {
      if (fieldStarted) {
        throw new UnprocessableEntityException(`Malformed quote in CSV near line ${rowStartLine}`);
      }
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (ch === ",") {
      row.push(field);
      field = "";
      fieldStarted = false;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") {
        i += 1;
      }
      pushRow();
      currentLine += 1;
      rowStartLine = currentLine;
      continue;
    }

    field += ch;
    fieldStarted = true;
  }

  if (inQuotes) {
    throw new UnprocessableEntityException(
      `Unclosed quoted field in CSV near line ${rowStartLine}`,
    );
  }

  if (fieldStarted || row.length > 0) {
    pushRow();
  }

  return records;
}

/**
 * Parses an RFC 4180 CSV payload and enforces allowlisted headers and row limits.
 */
export function parseGuestCsvDocument(csvContent: string): ParsedGuestCsvDocument {
  const records = parseRfc4180Records(csvContent);
  const headerRecord = records[0];
  if (!headerRecord || records.length < 2) {
    throw new UnprocessableEntityException(
      "CSV must include a header row and at least one data row",
    );
  }
  if (headerRecord.cells.length > MAX_CSV_COLUMNS) {
    throw new UnprocessableEntityException(`CSV exceeds maximum ${MAX_CSV_COLUMNS} columns`);
  }

  const seenHeaders = new Set<CanonicalGuestCsvField>();
  const unknownHeaders: string[] = [];
  const mappedHeaders: CanonicalGuestCsvField[] = [];

  for (const rawHeader of headerRecord.cells) {
    const normalized = rawHeader
      .normalize("NFC")
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "");
    const canonical = CSV_HEADER_ALIASES[normalized];
    if (!canonical) {
      unknownHeaders.push(rawHeader.trim() || "(empty)");
      continue;
    }
    if (seenHeaders.has(canonical)) {
      throw new UnprocessableEntityException(`Duplicate CSV column mapped to ${canonical}`);
    }
    seenHeaders.add(canonical);
    mappedHeaders.push(canonical);
  }

  if (unknownHeaders.length > 0) {
    throw new UnprocessableEntityException(
      `Unsupported CSV columns: ${unknownHeaders.slice(0, 5).join(", ")}`,
    );
  }
  if (!seenHeaders.has("name")) {
    throw new UnprocessableEntityException("CSV header must include a required name column");
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length > MAX_CSV_IMPORT_ROWS) {
    throw new UnprocessableEntityException(
      `CSV exceeds maximum ${MAX_CSV_IMPORT_ROWS} rows per import`,
    );
  }

  const rows = dataRecords.map((record) => {
    const values: Partial<Record<CanonicalGuestCsvField, string>> = {};
    for (let idx = 0; idx < mappedHeaders.length; idx += 1) {
      const header = mappedHeaders[idx];
      if (header) {
        values[header] = record.cells[idx] ?? "";
      }
    }
    return {
      rowNumber: record.rowNumber,
      columnCount: record.cells.length,
      values,
    };
  });

  return { headers: mappedHeaders, rows };
}

function parseNonNegativeCount(raw: string, fallback: number | null, field: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return fallback;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${field} must be a non-negative integer`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0 || value > 50) {
    throw new Error(`${field} must be between 0 and 50`);
  }
  return value;
}

const addressSchema = boundedText(300);
const relationshipSchema = boundedText(120);
const notesSchema = boundedText(1000);
const nameSchema = boundedText(160);

/**
 * Validates all parsed guest CSV rows using event-scoped category lookup and duplicate index hints.
 */
export function validateGuestCsvRows(
  document: ParsedGuestCsvDocument,
  activeCategoriesByNormalizedName: ReadonlyMap<string, { id: string; name: string }>,
  duplicateIndex: ReturnType<typeof buildGuestDuplicateIndex>,
): ValidatedCsvRowResult[] {
  return document.rows.map((row) => {
    const fieldErrors: CsvRowFieldError[] = [];
    let primaryCode: string | null = null;

    const addError = (code: string, field: string, message: string) => {
      primaryCode ??= code;
      fieldErrors.push({ field, message });
    };

    if (row.columnCount > document.headers.length) {
      addError(
        "COLUMN_COUNT_MISMATCH",
        "_row",
        `Row has ${row.columnCount} columns but header defines ${document.headers.length}`,
      );
    }

    const rawName = (row.values.name ?? "").trim();
    const parsedName = nameSchema.safeParse(rawName);
    if (!parsedName.success) {
      addError(
        "MISSING_REQUIRED_NAME",
        "name",
        rawName.length === 0
          ? "Guest name is required"
          : "Guest name must be 1..160 valid characters",
      );
    }

    let phone: string | null = null;
    const rawPhone = (row.values.phone ?? "").trim();
    if (rawPhone !== "") {
      const parsed = phoneSchema.safeParse(rawPhone);
      if (!parsed.success) {
        addError("INVALID_PHONE", "phone", "Phone must be 3..40 valid phone characters");
      } else {
        phone = parsed.data;
      }
    }

    let email: string | null = null;
    const rawEmail = (row.values.email ?? "").trim();
    if (rawEmail !== "") {
      const parsed = emailSchema.safeParse(rawEmail);
      if (!parsed.success) {
        addError("INVALID_EMAIL", "email", "Email address is invalid");
      } else {
        email = parsed.data;
      }
    }

    let address: string | null = null;
    const rawAddress = (row.values.address ?? "").trim();
    if (rawAddress !== "") {
      const parsed = addressSchema.safeParse(rawAddress);
      if (!parsed.success) {
        addError("INVALID_ADDRESS", "address", "Address must be at most 300 characters");
      } else {
        address = parsed.data;
      }
    }

    let relationship: string | null = null;
    const rawRelationship = (row.values.relationship ?? "").trim();
    if (rawRelationship !== "") {
      const parsed = relationshipSchema.safeParse(rawRelationship);
      if (!parsed.success) {
        addError(
          "INVALID_RELATIONSHIP",
          "relationship",
          "Relationship must be at most 120 characters",
        );
      } else {
        relationship = parsed.data;
      }
    }

    let categoryId: string | null = null;
    let categoryName: string | null = null;
    const rawCategory = (row.values.categoryName ?? "").trim();
    if (rawCategory !== "") {
      const match = activeCategoriesByNormalizedName.get(normalizeGuestName(rawCategory));
      if (!match) {
        addError(
          "CATEGORY_NOT_FOUND",
          "categoryName",
          "Unknown or archived category for this event",
        );
      } else {
        categoryId = match.id;
        categoryName = match.name;
      }
    }

    let companionCount = 0;
    try {
      companionCount =
        parseNonNegativeCount(row.values.companionCount ?? "", 0, "companionCount") ?? 0;
    } catch (error) {
      addError(
        "INVALID_COMPANION_COUNT",
        "companionCount",
        error instanceof Error ? error.message : "Invalid companionCount",
      );
    }

    let expectedAttendanceStatus: ExpectedAttendanceStatus = ExpectedAttendanceStatus.PENDING;
    const rawExpected = (row.values.expectedAttendanceStatus ?? "").trim().toUpperCase();
    if (rawExpected !== "") {
      if (
        rawExpected === "PENDING" ||
        rawExpected === "ACCEPTED" ||
        rawExpected === "DECLINED" ||
        rawExpected === "MAYBE"
      ) {
        expectedAttendanceStatus = rawExpected;
      } else {
        addError(
          "INVALID_EXPECTED_ATTENDANCE",
          "expectedAttendanceStatus",
          "Expected attendance must be PENDING, ACCEPTED, DECLINED, or MAYBE",
        );
      }
    }

    let actualAttendanceStatus: ActualAttendanceStatus = ActualAttendanceStatus.UNKNOWN;
    const rawActualStatus = (row.values.actualAttendanceStatus ?? "").trim().toUpperCase();
    if (rawActualStatus !== "") {
      if (
        rawActualStatus === "UNKNOWN" ||
        rawActualStatus === "ATTENDED" ||
        rawActualStatus === "NO_SHOW"
      ) {
        actualAttendanceStatus = rawActualStatus;
      } else {
        addError(
          "INVALID_ACTUAL_ATTENDANCE",
          "actualAttendanceStatus",
          "Actual attendance status must be UNKNOWN, ATTENDED, or NO_SHOW",
        );
      }
    }

    let actualAttendanceCount: number | null = null;
    try {
      actualAttendanceCount = parseNonNegativeCount(
        row.values.actualAttendanceCount ?? "",
        null,
        "actualAttendanceCount",
      );
    } catch (error) {
      addError(
        "INVALID_ACTUAL_ATTENDANCE_COUNT",
        "actualAttendanceCount",
        error instanceof Error ? error.message : "Invalid actualAttendanceCount",
      );
    }

    let notes: string | null = null;
    const rawNotes = (row.values.notes ?? "").trim();
    if (rawNotes !== "") {
      const parsed = notesSchema.safeParse(rawNotes);
      if (!parsed.success) {
        addError("INVALID_NOTES", "notes", "Notes must be at most 1000 characters");
      } else {
        notes = parsed.data;
      }
    }

    if (fieldErrors.length > 0 || !parsedName.success) {
      return {
        rowNumber: row.rowNumber,
        valid: false,
        guest: null,
        errorCode: primaryCode ?? "INVALID_ROW",
        errorMessage: fieldErrors[0]?.message ?? "Invalid guest row",
        fieldErrors,
        duplicateHints: [],
      };
    }

    const validGuest: ValidatedGuestImportData = {
      name: parsedName.data,
      normalizedName: normalizeGuestName(parsedName.data),
      phone,
      email,
      address,
      relationship,
      categoryId,
      categoryName,
      companionCount,
      expectedAttendanceStatus,
      actualAttendanceStatus,
      actualAttendanceCount,
      notes,
    };

    const duplicateHints = duplicateIndex.findAndIndexRow(row.rowNumber, validGuest, true);

    return {
      rowNumber: row.rowNumber,
      valid: true,
      guest: validGuest,
      errorCode: null,
      errorMessage: null,
      fieldErrors: [],
      duplicateHints,
    };
  });
}

export const EXPORT_GUEST_CSV_HEADERS = [
  "id",
  "name",
  "phone",
  "email",
  "address",
  "relationship",
  "category",
  "groups",
  "companionCount",
  "expectedAttendanceStatus",
  "actualAttendanceStatus",
  "actualAttendanceCount",
  "notes",
  "archivedAt",
  "createdAt",
  "updatedAt",
] as const;

/**
 * Formats one RFC 4180 CSV cell after neutralizing spreadsheet formula triggers (AT-10).
 */
export function formatNeutralizedCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = sanitizeSpreadsheetCell(raw);
  if (safe.includes('"') || safe.includes(",") || safe.includes("\r") || safe.includes("\n")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serializes authorized guest views as UTF-8 BOM CSV with neutralized spreadsheet formulas.
 */
export function serializeGuestsCsv(guests: readonly GuestView[]): string {
  const lines: string[] = [EXPORT_GUEST_CSV_HEADERS.join(",")];

  for (const guest of guests) {
    const groupNames = guest.groups.map((group) => group.name).join("; ");
    const rowValues: readonly (string | number | null | undefined)[] = [
      guest.id,
      guest.name,
      guest.phone,
      guest.email,
      guest.address,
      guest.relationship,
      guest.categoryName,
      groupNames,
      guest.companionCount,
      guest.expectedAttendanceStatus,
      guest.actualAttendanceStatus,
      guest.actualAttendanceCount,
      guest.notes,
      guest.archivedAt,
      guest.createdAt,
      guest.updatedAt,
    ];
    lines.push(rowValues.map(formatNeutralizedCsvCell).join(","));
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
