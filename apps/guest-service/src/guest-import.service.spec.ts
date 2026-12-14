import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  GuestImportPolicy,
  GuestImportRowOutcome,
  GuestImportStatus,
  Prisma,
  type GuestImport,
  type PrismaClient,
} from "../generated/prisma/index.js";
import {
  buildGuestDuplicateIndex,
  parseGuestCsvDocument,
  validateGuestCsvRows,
} from "./guest-csv.js";
import { GuestImportService } from "./guest-import.service.js";
import {
  HttpGuestImportFileAdapter,
  SyntheticGuestImportFileAdapter,
} from "./import-file.adapter.js";

describe("WG-S4-04 Guest CSV parser, file adapter and import service", () => {
  it("parses RFC 4180 CSV with BOM, CRLF, quoted commas/newlines and preserves line numbers", () => {
    const csv =
      '\uFEFF"Full Name",Phone,Category,Notes\r\n' +
      '"Sokha, Dara",+855 12 345 678,Family,"Table 1\r\n""VIP"" corner"\r\n' +
      "\r\n" +
      '"Bopha Chan",099112233,,=SUM(A1:A2)\r\n';

    const doc = parseGuestCsvDocument(csv);
    expect(doc.headers).toEqual(["name", "phone", "categoryName", "notes"]);
    expect(doc.rows).toHaveLength(2);
    expect(doc.rows[0]).toEqual({
      rowNumber: 2,
      columnCount: 4,
      values: {
        name: "Sokha, Dara",
        phone: "+855 12 345 678",
        categoryName: "Family",
        notes: 'Table 1\n"VIP" corner',
      },
    });
    expect(doc.rows[1]).toEqual({
      rowNumber: 5,
      columnCount: 4,
      values: {
        name: "Bopha Chan",
        phone: "099112233",
        categoryName: "",
        notes: "=SUM(A1:A2)",
      },
    });
  });

  it("rejects malformed CSV headers, unclosed quotes, NUL bytes and row limits", () => {
    expect(() => parseGuestCsvDocument("phone,email\n012345678,a@b.test")).toThrow(
      UnprocessableEntityException,
    );
    expect(() => parseGuestCsvDocument("name,unknown_col\nSokha,x")).toThrow(
      UnprocessableEntityException,
    );
    expect(() => parseGuestCsvDocument("name,full name\nSokha,Dara")).toThrow(
      UnprocessableEntityException,
    );
    expect(() => parseGuestCsvDocument("name\n")).toThrow(UnprocessableEntityException);
    expect(() => parseGuestCsvDocument('name\n"unclosed')).toThrow(UnprocessableEntityException);
    expect(() => parseGuestCsvDocument("name\nSokha\0Dara")).toThrow(UnprocessableEntityException);

    const tooMany = ["name", ...Array.from({ length: 5001 }, (_, i) => `Guest ${i}`)].join("\n");
    expect(() => parseGuestCsvDocument(tooMany)).toThrow(UnprocessableEntityException);
  });

  it("validates rows, resolves event categories, detects duplicates non-blockingly and flags errors", () => {
    const existingId = randomUUID();
    const familyId = randomUUID();
    const doc = parseGuestCsvDocument(
      [
        "name,phone,email,category,companionCount,expectedAttendance,notes",
        "Sokha Dara,+855 12 111 222,SOKHA@EXAMPLE.TEST,family,2,accepted,=cmd|calc",
        "Sokha Dara,(+855)12-111-222,,,0,maybe,Duplicate in batch and existing",
        ",012345678,bad-email,UnknownCat,1.5,WRONG_ENUM,",
      ].join("\n"),
    );

    const categories = new Map([["family", { id: familyId, name: "Family" }]]);
    const dupIndex = buildGuestDuplicateIndex([
      {
        id: existingId,
        name: "Sokha Dara",
        normalizedName: "sokha dara",
        phone: "+85512111222",
        email: null,
      },
    ]);

    const results = validateGuestCsvRows(doc, categories, dupIndex);
    expect(results).toHaveLength(3);

    expect(results[0]?.valid).toBe(true);
    expect(results[0]?.guest?.email).toBe("sokha@example.test");
    expect(results[0]?.guest?.categoryId).toBe(familyId);
    expect(results[0]?.guest?.notes).toBe("=cmd|calc");
    expect(results[0]?.duplicateHints).toEqual([
      {
        existingGuestId: existingId,
        batchRowNumber: null,
        name: "Sokha Dara",
        phone: "+85512111222",
        email: null,
        matchReasons: ["NAME", "PHONE"],
      },
    ]);

    expect(results[1]?.valid).toBe(true);
    expect(results[1]?.duplicateHints).toHaveLength(2);
    expect(results[1]?.duplicateHints.map((h) => h.batchRowNumber)).toContain(2);

    expect(results[2]?.valid).toBe(false);
    expect(results[2]?.errorCode).toBe("MISSING_REQUIRED_NAME");
    expect(results[2]?.fieldErrors.map((e) => e.field)).toEqual([
      "name",
      "email",
      "categoryName",
      "companionCount",
      "expectedAttendanceStatus",
    ]);
  });

  it("enforces event isolation, MIME type and size on SyntheticGuestImportFileAdapter and HttpGuestImportFileAdapter", async () => {
    const eventA = randomUUID();
    const eventB = randomUUID();
    const fileOk = randomUUID();
    const fileBadMime = randomUUID();

    const synthetic = new SyntheticGuestImportFileAdapter();
    synthetic.registerFile({
      fileId: fileOk,
      eventId: eventA,
      mimeType: "text/csv; charset=utf-8",
      sizeBytes: 18,
      originalFileName: "guests.csv",
      csvContent: "name\nSokha Chanthou",
    });
    synthetic.registerFile({
      fileId: fileBadMime,
      eventId: eventA,
      mimeType: "application/pdf",
      sizeBytes: 10,
      originalFileName: "not-csv.pdf",
      csvContent: "%PDF-1.4\n",
    });

    const loaded = await synthetic.readValidatedCsv(eventA, fileOk, randomUUID());
    expect(loaded.originalFileName).toBe("guests.csv");

    await expect(synthetic.readValidatedCsv(eventB, fileOk, randomUUID())).rejects.toThrow(
      NotFoundException,
    );
    await expect(synthetic.readValidatedCsv(eventA, fileBadMime, randomUUID())).rejects.toThrow(
      UnprocessableEntityException,
    );

    const internalToken = "t".repeat(32);
    const server = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${internalToken}`) {
        res.statusCode = 401;
        res.end();
        return;
      }
      if (req.url?.includes(fileOk) && req.url.includes(eventA)) {
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            data: {
              fileId: fileOk,
              eventId: eventA,
              mimeType: "text/csv",
              sizeBytes: 18,
              originalFileName: "remote.csv",
              csvContent: "name\nArun Seng",
            },
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === "string") throw new Error("Expected TCP address");
      const httpAdapter = new HttpGuestImportFileAdapter(
        `http://127.0.0.1:${addr.port}`,
        internalToken,
      );
      const remote = await httpAdapter.readValidatedCsv(eventA, fileOk, randomUUID());
      expect(remote.csvContent).toBe("name\nArun Seng");
      await expect(httpAdapter.readValidatedCsv(eventB, fileOk, randomUUID())).rejects.toThrow(
        NotFoundException,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("enforces Idempotency-Key, XOR source input, partial/all-or-nothing policies and safe P2002 replay", async () => {
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();
    const adapter = new SyntheticGuestImportFileAdapter();
    const dbMock = { $transaction: jest.fn() } as unknown as PrismaClient;
    const service = new GuestImportService(dbMock, adapter);

    await expect(
      service.createImport(
        eventId,
        { csvContent: "name\nSokha" },
        "not-a-uuid",
        actorId,
        correlationId,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createImport(
        eventId,
        { fileId: randomUUID(), csvContent: "name\nSokha" },
        randomUUID(),
        actorId,
        correlationId,
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(
      service.createImport(
        eventId,
        { csvContent: "name\nSokha", policy: "INVALID_POLICY" },
        randomUUID(),
        actorId,
        correlationId,
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(service.listImports(eventId, { cursor: "bad" })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.listImportErrors(eventId, randomUUID(), { cursor: "bad" }),
    ).rejects.toThrow(BadRequestException);

    const createdGuests: unknown[] = [];
    const createdRows: unknown[] = [];
    const createdOutbox: unknown[] = [];
    let savedJob: GuestImport | null = null;

    const makeTx = () => ({
      guestImport: {
        findUnique: jest.fn(async () => savedJob),
        create: jest.fn(async ({ data }: { data: GuestImport }) => {
          savedJob = {
            ...data,
            createdAt: new Date("2026-12-14T07:00:00.000Z"),
            updatedAt: new Date("2026-12-14T07:00:00.000Z"),
          };
          return savedJob;
        }),
      },
      guestCategory: { findMany: jest.fn(async () => []) },
      guest: {
        findMany: jest.fn(async () => []),
        createMany: jest.fn(async ({ data }: { data: unknown[] }) => {
          createdGuests.push(...data);
          return { count: data.length };
        }),
      },
      guestImportRow: {
        createMany: jest.fn(async ({ data }: { data: unknown[] }) => {
          createdRows.push(...data);
          return { count: data.length };
        }),
      },
      outboxEvent: {
        create: jest.fn(async ({ data }: { data: unknown }) => {
          createdOutbox.push(data);
          return data;
        }),
      },
    });

    const prismaStateful = {
      $transaction: jest.fn(async (cb: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        cb(makeTx()),
      ),
      guestImport: {
        findUnique: jest.fn(async () => savedJob),
      },
    } as unknown as PrismaClient;

    const statefulService = new GuestImportService(prismaStateful, adapter);
    const idempotencyKey = randomUUID();
    const csvPayload = "name,email\nSokha Chan,sokha@example.test\n,invalid-email";

    const first = await statefulService.createImport(
      eventId,
      { csvContent: csvPayload },
      idempotencyKey,
      actorId,
      correlationId,
    );
    expect(first.policy).toBe(GuestImportPolicy.PARTIAL_SUCCESS);
    expect(first.status).toBe(GuestImportStatus.PARTIAL_SUCCESS);
    expect(first.rowCounts).toEqual({ total: 2, imported: 1, invalid: 1, skipped: 0 });
    expect(createdGuests).toHaveLength(1);
    expect(createdRows).toHaveLength(2);
    expect(createdOutbox).toHaveLength(1);

    // Same Idempotency-Key & payload replays saved job without creating duplicate guests
    const replay = await statefulService.createImport(
      eventId,
      { csvContent: csvPayload },
      idempotencyKey,
      actorId,
      correlationId,
    );
    expect(replay.id).toBe(first.id);
    expect(createdGuests).toHaveLength(1);

    // Same Idempotency-Key with modified payload conflicts (409)
    await expect(
      statefulService.createImport(
        eventId,
        { csvContent: "name,email\nDifferent Guest,diff@example.test" },
        idempotencyKey,
        actorId,
        correlationId,
      ),
    ).rejects.toThrow(ConflictException);

    // Simulated concurrent P2002 race replays committed record safely
    const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "6.19.3",
    });
    const raceService = new GuestImportService(
      {
        $transaction: jest.fn(async () => {
          throw p2002;
        }),
        guestImport: { findUnique: jest.fn(async () => savedJob) },
      } as unknown as PrismaClient,
      adapter,
    );
    const raceReplay = await raceService.createImport(
      eventId,
      { csvContent: csvPayload },
      idempotencyKey,
      actorId,
      correlationId,
    );
    expect(raceReplay.id).toBe(first.id);

    // ALL_OR_NOTHING policy rolls back all guest creation when any row fails
    savedJob = null;
    createdGuests.length = 0;
    createdRows.length = 0;
    const atomicResult = await statefulService.createImport(
      eventId,
      { csvContent: csvPayload, policy: "ALL_OR_NOTHING" },
      randomUUID(),
      actorId,
      correlationId,
    );
    expect(atomicResult.status).toBe(GuestImportStatus.FAILED);
    expect(atomicResult.rowCounts).toEqual({ total: 2, imported: 0, invalid: 1, skipped: 1 });
    expect(createdGuests).toHaveLength(0);
    expect((createdRows[0] as { outcome: GuestImportRowOutcome }).outcome).toBe(
      GuestImportRowOutcome.SKIPPED,
    );
    expect((createdRows[1] as { outcome: GuestImportRowOutcome }).outcome).toBe(
      GuestImportRowOutcome.FAILED,
    );
  });
});
