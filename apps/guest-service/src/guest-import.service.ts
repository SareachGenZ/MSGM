import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { z } from "zod";
import {
  GuestImportPolicy,
  GuestImportRowOutcome,
  GuestImportStatus,
  Prisma,
  type GuestImport,
  type GuestImportRow,
  type PrismaClient,
} from "../generated/prisma/index.js";
import {
  buildGuestDuplicateIndex,
  parseGuestCsvDocument,
  validateGuestCsvRows,
  type CsvRowFieldError,
  type ValidatedCsvRowResult,
} from "./guest-csv.js";
import {
  createGuestImportSchema,
  decodeGuestCursor,
  decodeImportRowCursor,
  encodeGuestCursor,
  encodeImportRowCursor,
  guestImportPreviewSchema,
  listGuestImportsQuerySchema,
  listImportErrorsQuerySchema,
} from "./guest-fields.js";
import type { GuestImportFileAdapter } from "./import-file.adapter.js";

const PREVIEW_ROW_DISPLAY_LIMIT = 1_000;
const BATCH_INSERT_CHUNK_SIZE = 1_000;

export interface GuestImportJobView {
  readonly id: string;
  readonly eventId: string;
  readonly fileId: string | null;
  readonly actorId: string;
  readonly originalFileName: string | null;
  readonly policy: GuestImportPolicy;
  readonly status: GuestImportStatus;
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

export interface GuestImportRowView {
  readonly id: string;
  readonly rowNumber: number;
  readonly outcome: GuestImportRowOutcome;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly fieldErrors: readonly CsvRowFieldError[];
  readonly guestId: string | null;
  readonly duplicateHintsCount: number;
}

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function presentImportJob(job: GuestImport): GuestImportJobView {
  return {
    id: job.id,
    eventId: job.eventId,
    fileId: job.fileId,
    actorId: job.actorId,
    originalFileName: job.originalFileName,
    policy: job.policy,
    status: job.status,
    rowCounts: {
      total: job.totalRows,
      imported: job.importedCount,
      invalid: job.invalidCount,
      skipped: job.skippedCount,
    },
    duplicateHintCount: job.duplicateHintCount,
    failureCode: job.failureCode,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
  };
}

function presentImportRow(row: GuestImportRow): GuestImportRowView {
  const fieldErrors = Array.isArray(row.fieldErrorsJson)
    ? (row.fieldErrorsJson as unknown as CsvRowFieldError[])
    : [];
  return {
    id: row.id,
    rowNumber: row.rowNumber,
    outcome: row.outcome,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    fieldErrors,
    guestId: row.guestId,
    duplicateHintsCount: row.duplicateHintsCount,
  };
}

/**
 * Manages event-scoped CSV guest preview, row validation, idempotent batch imports,
 * and paginated row error inspection.
 */
export class GuestImportService {
  constructor(
    private readonly db: PrismaClient,
    private readonly fileAdapter: GuestImportFileAdapter,
  ) {}

  async preview(eventId: string, input: unknown, correlationId: string) {
    const parsed = guestImportPreviewSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid CSV preview payload");
    }

    const resolved = await this.resolveCsvSource(
      eventId,
      parsed.data.fileId,
      parsed.data.csvContent,
      parsed.data.originalFileName,
      correlationId,
    );
    const document = parseGuestCsvDocument(resolved.csvContent);

    const { categoriesByNormalizedName, existingGuests } = await this.db.$transaction(async (tx) =>
      this.loadEventContext(tx, eventId),
    );
    const duplicateIndex = buildGuestDuplicateIndex(existingGuests);
    const results = validateGuestCsvRows(document, categoriesByNormalizedName, duplicateIndex);

    const validCount = results.filter((r) => r.valid).length;
    const invalidCount = results.length - validCount;
    const duplicateHintCount = results.filter((r) => r.duplicateHints.length > 0).length;

    return {
      data: {
        fileId: resolved.fileId,
        originalFileName: resolved.originalFileName,
        defaultPolicy: GuestImportPolicy.PARTIAL_SUCCESS,
        headers: document.headers,
        rowCounts: {
          total: results.length,
          valid: validCount,
          invalid: invalidCount,
        },
        duplicateHintCount,
        rows: results.slice(0, PREVIEW_ROW_DISPLAY_LIMIT),
        rowsTruncated: results.length > PREVIEW_ROW_DISPLAY_LIMIT,
      },
    };
  }

  async createImport(
    eventId: string,
    input: unknown,
    idempotencyKeyHeader: unknown,
    actorId: string,
    correlationId: string,
  ): Promise<GuestImportJobView> {
    const keyResult = z
      .uuid()
      .safeParse(typeof idempotencyKeyHeader === "string" ? idempotencyKeyHeader.trim() : "");
    if (!keyResult.success) {
      throw new BadRequestException("Valid Idempotency-Key UUID header is required");
    }
    const idempotencyKey = keyResult.data.toLowerCase();

    const parsed = createGuestImportSchema.safeParse(input);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest import payload");
    }

    const policy =
      parsed.data.policy === "ALL_OR_NOTHING"
        ? GuestImportPolicy.ALL_OR_NOTHING
        : GuestImportPolicy.PARTIAL_SUCCESS;

    const resolved = await this.resolveCsvSource(
      eventId,
      parsed.data.fileId,
      parsed.data.csvContent,
      parsed.data.originalFileName,
      correlationId,
    );
    const document = parseGuestCsvDocument(resolved.csvContent);
    const payloadHash = sha256Hex(
      JSON.stringify({
        policy,
        fileId: resolved.fileId,
        originalFileName: resolved.originalFileName,
        csvSha256: sha256Hex(resolved.csvContent),
      }),
    );

    try {
      return await this.db.$transaction(async (tx) => {
        const existing = await tx.guestImport.findUnique({
          where: { eventId_idempotencyKey: { eventId, idempotencyKey } },
        });
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            throw new ConflictException("Idempotency-Key reused with a different import payload");
          }
          return presentImportJob(existing);
        }

        const { categoriesByNormalizedName, existingGuests } = await this.loadEventContext(
          tx,
          eventId,
        );
        const duplicateIndex = buildGuestDuplicateIndex(existingGuests);
        const results = validateGuestCsvRows(document, categoriesByNormalizedName, duplicateIndex);

        return this.persistImportJob({
          tx,
          eventId,
          actorId,
          idempotencyKey,
          payloadHash,
          fileId: resolved.fileId,
          originalFileName: resolved.originalFileName,
          policy,
          results,
          correlationId,
        });
      });
    } catch (error) {
      if (isUniqueError(error)) {
        const existing = await this.db.guestImport.findUnique({
          where: { eventId_idempotencyKey: { eventId, idempotencyKey } },
        });
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            throw new ConflictException("Idempotency-Key reused with a different import payload");
          }
          return presentImportJob(existing);
        }
      }
      throw error;
    }
  }

  async listImports(eventId: string, query: unknown) {
    const parsed = listGuestImportsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid guest imports query");
    }
    const { limit, cursor } = parsed.data;
    const decoded = cursor ? decodeGuestCursor(cursor) : null;
    if (cursor && !decoded) {
      throw new BadRequestException("Invalid pagination cursor");
    }

    const where: Prisma.GuestImportWhereInput = {
      eventId,
      ...(decoded
        ? {
            OR: [
              { createdAt: { lt: decoded.createdAt } },
              { createdAt: decoded.createdAt, id: { lt: decoded.id } },
            ],
          }
        : {}),
    };

    const rows = await this.db.guestImport.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? encodeGuestCursor(last.createdAt, last.id) : null;

    return {
      data: items.map(presentImportJob),
      meta: { nextCursor, hasMore },
    };
  }

  async getImport(eventId: string, jobId: string): Promise<GuestImportJobView> {
    const job = await this.db.guestImport.findFirst({
      where: { id: jobId, eventId },
    });
    if (!job) {
      throw new NotFoundException("Guest import job not found");
    }
    return presentImportJob(job);
  }

  async listImportErrors(eventId: string, jobId: string, query: unknown) {
    const parsed = listImportErrorsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new UnprocessableEntityException("Invalid import rows query");
    }
    const { outcome, limit, cursor } = parsed.data;
    const decoded = cursor ? decodeImportRowCursor(cursor) : null;
    if (cursor && !decoded) {
      throw new BadRequestException("Invalid pagination cursor");
    }

    const job = await this.db.guestImport.findFirst({
      where: { id: jobId, eventId },
      select: { id: true },
    });
    if (!job) {
      throw new NotFoundException("Guest import job not found");
    }

    const outcomeFilter: Prisma.GuestImportRowWhereInput["outcome"] =
      outcome === "ALL_ERRORS"
        ? { in: [GuestImportRowOutcome.FAILED, GuestImportRowOutcome.SKIPPED] }
        : outcome;

    const rows = await this.db.guestImportRow.findMany({
      where: {
        eventId,
        importId: jobId,
        outcome: outcomeFilter,
        ...(decoded ? { rowNumber: { gt: decoded.rowNumber } } : {}),
      },
      orderBy: [{ rowNumber: "asc" }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? encodeImportRowCursor(last.rowNumber) : null;

    return {
      data: items.map(presentImportRow),
      meta: { nextCursor, hasMore },
    };
  }

  private async resolveCsvSource(
    eventId: string,
    fileId: string | undefined,
    csvContent: string | undefined,
    originalFileName: string | undefined,
    correlationId: string,
  ): Promise<{ fileId: string | null; originalFileName: string | null; csvContent: string }> {
    if (fileId) {
      const file = await this.fileAdapter.readValidatedCsv(eventId, fileId, correlationId);
      return {
        fileId: file.fileId,
        originalFileName: originalFileName ?? file.originalFileName,
        csvContent: file.csvContent,
      };
    }
    return {
      fileId: null,
      originalFileName: originalFileName ?? null,
      csvContent: csvContent ?? "",
    };
  }

  private async loadEventContext(tx: Prisma.TransactionClient, eventId: string) {
    const [categories, existingGuests] = await Promise.all([
      tx.guestCategory.findMany({
        where: { eventId, archivedAt: null },
        select: { id: true, name: true, normalizedName: true },
      }),
      tx.guest.findMany({
        where: { eventId, archivedAt: null },
        select: { id: true, name: true, normalizedName: true, phone: true, email: true },
      }),
    ]);

    const categoriesByNormalizedName = new Map<string, { id: string; name: string }>();
    for (const category of categories) {
      categoriesByNormalizedName.set(category.normalizedName, {
        id: category.id,
        name: category.name,
      });
    }

    return { categoriesByNormalizedName, existingGuests };
  }

  private async persistImportJob(params: {
    readonly tx: Prisma.TransactionClient;
    readonly eventId: string;
    readonly actorId: string;
    readonly idempotencyKey: string;
    readonly payloadHash: string;
    readonly fileId: string | null;
    readonly originalFileName: string | null;
    readonly policy: GuestImportPolicy;
    readonly results: readonly ValidatedCsvRowResult[];
    readonly correlationId: string;
  }): Promise<GuestImportJobView> {
    const {
      tx,
      eventId,
      actorId,
      idempotencyKey,
      payloadHash,
      fileId,
      originalFileName,
      policy,
      results,
      correlationId,
    } = params;

    const importId = randomUUID();
    const now = new Date();
    const validRows = results.filter((row) => row.valid && row.guest !== null);
    const invalidCount = results.length - validRows.length;
    const shouldCommitValidGuests =
      validRows.length > 0 && (policy === GuestImportPolicy.PARTIAL_SUCCESS || invalidCount === 0);

    const guestsToCreate: Prisma.GuestCreateManyInput[] = [];
    const importRowsToCreate: Prisma.GuestImportRowCreateManyInput[] = [];
    let importedCount = 0;
    let skippedCount = 0;
    let duplicateHintCount = 0;

    for (const row of results) {
      if (row.valid && row.guest) {
        if (row.duplicateHints.length > 0) {
          duplicateHintCount += 1;
        }
        if (shouldCommitValidGuests) {
          const guestId = randomUUID();
          importedCount += 1;
          guestsToCreate.push({
            id: guestId,
            eventId,
            name: row.guest.name,
            normalizedName: row.guest.normalizedName,
            phone: row.guest.phone,
            email: row.guest.email,
            address: row.guest.address,
            relationship: row.guest.relationship,
            categoryId: row.guest.categoryId,
            companionCount: row.guest.companionCount,
            expectedAttendanceStatus: row.guest.expectedAttendanceStatus,
            actualAttendanceCount: row.guest.actualAttendanceCount,
            actualAttendanceStatus: row.guest.actualAttendanceStatus,
            notes: row.guest.notes,
          });
          importRowsToCreate.push({
            id: randomUUID(),
            eventId,
            importId,
            rowNumber: row.rowNumber,
            outcome: GuestImportRowOutcome.IMPORTED,
            errorCode: null,
            errorMessage: null,
            fieldErrorsJson: Prisma.DbNull,
            guestId,
            duplicateHintsCount: row.duplicateHints.length,
          });
        } else {
          skippedCount += 1;
          importRowsToCreate.push({
            id: randomUUID(),
            eventId,
            importId,
            rowNumber: row.rowNumber,
            outcome: GuestImportRowOutcome.SKIPPED,
            errorCode: "ROLLED_BACK_ALL_OR_NOTHING",
            errorMessage: "Skipped because ALL_OR_NOTHING policy rolled back on invalid rows",
            fieldErrorsJson: Prisma.DbNull,
            guestId: null,
            duplicateHintsCount: row.duplicateHints.length,
          });
        }
      } else {
        importRowsToCreate.push({
          id: randomUUID(),
          eventId,
          importId,
          rowNumber: row.rowNumber,
          outcome: GuestImportRowOutcome.FAILED,
          errorCode: row.errorCode ?? "INVALID_ROW",
          errorMessage: row.errorMessage ?? "Invalid guest row",
          fieldErrorsJson: row.fieldErrors as unknown as Prisma.InputJsonValue,
          guestId: null,
          duplicateHintsCount: 0,
        });
      }
    }

    const status: GuestImportStatus =
      invalidCount === 0
        ? GuestImportStatus.COMPLETED
        : shouldCommitValidGuests
          ? GuestImportStatus.PARTIAL_SUCCESS
          : GuestImportStatus.FAILED;
    const failureCode =
      status === GuestImportStatus.FAILED
        ? policy === GuestImportPolicy.ALL_OR_NOTHING
          ? "ALL_OR_NOTHING_ROW_ERRORS"
          : "ALL_ROWS_INVALID"
        : null;

    for (let offset = 0; offset < guestsToCreate.length; offset += BATCH_INSERT_CHUNK_SIZE) {
      await tx.guest.createMany({
        data: guestsToCreate.slice(offset, offset + BATCH_INSERT_CHUNK_SIZE),
      });
    }

    const job = await tx.guestImport.create({
      data: {
        id: importId,
        eventId,
        fileId,
        actorId,
        idempotencyKey,
        payloadHash,
        originalFileName,
        policy,
        status,
        totalRows: results.length,
        importedCount,
        invalidCount,
        skippedCount,
        duplicateHintCount,
        failureCode,
        completedAt: now,
      },
    });

    for (let offset = 0; offset < importRowsToCreate.length; offset += BATCH_INSERT_CHUNK_SIZE) {
      await tx.guestImportRow.createMany({
        data: importRowsToCreate.slice(offset, offset + BATCH_INSERT_CHUNK_SIZE),
      });
    }

    await tx.outboxEvent.create({
      data: {
        id: randomUUID(),
        eventId: randomUUID(),
        aggregateId: job.id,
        aggregateVersion: 1,
        eventType:
          status === GuestImportStatus.FAILED ? "guest.import_failed" : "guest.import_completed",
        schemaVersion: 1,
        eventIdScope: eventId,
        correlationId,
        occurredAt: now,
        payloadJson: {
          actorId,
          importId: job.id,
          eventIdScope: eventId,
          policy,
          status,
          totalRows: results.length,
          importedCount,
          invalidCount,
          skippedCount,
        },
      },
    });

    return presentImportJob(job);
  }
}
