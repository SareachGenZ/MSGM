import {
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { z } from "zod";
import { MAX_CSV_IMPORT_BYTES } from "./guest-fields.js";

const ALLOWED_CSV_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "text/plain",
  "application/vnd.ms-excel",
]);

export interface ValidatedImportFile {
  readonly fileId: string;
  readonly eventId: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly originalFileName: string | null;
  readonly csvContent: string;
}

/**
 * Early file adapter contract for S4 CSV import ahead of S10 file-service delivery (D10).
 */
export interface GuestImportFileAdapter {
  readValidatedCsv(
    eventId: string,
    fileId: string,
    correlationId: string,
  ): Promise<ValidatedImportFile>;
}

export const GUEST_IMPORT_FILE_ADAPTER = Symbol("GUEST_IMPORT_FILE_ADAPTER");

function validateFileMetadata(eventId: string, record: ValidatedImportFile): ValidatedImportFile {
  if (record.eventId.toLowerCase() !== eventId.toLowerCase()) {
    throw new NotFoundException("Import file not found");
  }

  const baseMime = record.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_CSV_MIME_TYPES.has(baseMime)) {
    throw new UnprocessableEntityException("Unsupported import file type");
  }

  const actualBytes = Buffer.byteLength(record.csvContent, "utf8");
  if (
    record.sizeBytes <= 0 ||
    record.sizeBytes > MAX_CSV_IMPORT_BYTES ||
    actualBytes === 0 ||
    actualBytes > MAX_CSV_IMPORT_BYTES ||
    record.csvContent.includes("\0")
  ) {
    throw new UnprocessableEntityException("Import file size or content is invalid");
  }

  return record;
}

/**
 * Private event-scoped synthetic CSV file adapter used by tests and pre-S10 import verification.
 */
export class SyntheticGuestImportFileAdapter implements GuestImportFileAdapter {
  private readonly files = new Map<string, ValidatedImportFile>();

  registerFile(file: ValidatedImportFile): void {
    this.files.set(file.fileId.toLowerCase(), file);
  }

  clearFiles(): void {
    this.files.clear();
  }

  async readValidatedCsv(
    eventId: string,
    fileId: string,
    _correlationId: string,
  ): Promise<ValidatedImportFile> {
    const record = this.files.get(fileId.toLowerCase());
    if (!record) {
      throw new NotFoundException("Import file not found");
    }
    return validateFileMetadata(eventId, record);
  }
}

const remoteFilePayloadSchema = z.object({
  data: z.object({
    fileId: z.uuid(),
    eventId: z.uuid(),
    mimeType: z.string().min(1).max(120),
    sizeBytes: z.number().int().nonnegative(),
    originalFileName: z.string().max(180).nullable(),
    csvContent: z.string(),
  }),
});

/**
 * Internal HTTP client for S10 file-service validated CSV retrieval (D10 early contract).
 */
export class HttpGuestImportFileAdapter implements GuestImportFileAdapter {
  constructor(
    private readonly fileServiceOrigin: string,
    private readonly internalServiceToken: string,
  ) {}

  async readValidatedCsv(
    eventId: string,
    fileId: string,
    correlationId: string,
  ): Promise<ValidatedImportFile> {
    const url = new URL(
      `/internal/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}/validated-csv`,
      this.fileServiceOrigin,
    );

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          authorization: `Bearer ${this.internalServiceToken}`,
          "x-correlation-id": correlationId,
        },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      throw new ServiceUnavailableException("Import file service unavailable");
    }

    if (response.status === 404) {
      throw new NotFoundException("Import file not found");
    }
    if (response.status === 422) {
      throw new UnprocessableEntityException("Import file validation failed");
    }
    if (!response.ok) {
      throw new ServiceUnavailableException("Import file service unavailable");
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new ServiceUnavailableException("Import file service unavailable");
    }
    const parsed = remoteFilePayloadSchema.safeParse(json);
    if (!parsed.success || parsed.data.data.fileId.toLowerCase() !== fileId.toLowerCase()) {
      throw new ServiceUnavailableException("Import file service unavailable");
    }

    return validateFileMetadata(eventId, parsed.data.data);
  }
}
