import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { PrismaClient } from "../generated/prisma/index.js";
import {
  decodeGuestCursor,
  decodeGuestNameCursor,
  encodeGuestCursor,
  encodeGuestNameCursor,
  normalizeGuestName,
} from "./guest-fields.js";
import { GuestService } from "./guest.service.js";
import { formatNeutralizedCsvCell, serializeGuestsCsv } from "./guest-csv.js";

describe("WG-S4-01 GuestService validation, scoping and archive", () => {
  it("normalizes unicode names and round-trips cursor payloads", () => {
    expect(normalizeGuestName("  Sokha   Chanthou  ")).toBe("sokha chanthou");
    const createdAt = new Date("2026-12-14T04:00:00.123Z");
    const id = randomUUID();
    const token = encodeGuestCursor(createdAt, id);
    expect(decodeGuestCursor(token)).toEqual({ createdAt, id });
    const nameToken = encodeGuestNameCursor("sokha chanthou", id);
    expect(decodeGuestNameCursor(nameToken)).toEqual({ normalizedName: "sokha chanthou", id });
    expect(decodeGuestNameCursor(token)).toBeNull();
  });

  it("rejects invalid guest creation inputs before starting a transaction", async () => {
    const transaction = jest.fn();
    const service = new GuestService({ $transaction: transaction } as unknown as PrismaClient);
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    const invalidPayloads: unknown[] = [
      {},
      { name: "   " },
      { name: "Sokha\0Dara" },
      { name: "Sokha", phone: "invalid-phone!" },
      { name: "Sokha", email: "not-an-email" },
      { name: "Sokha", companionCount: -1 },
      { name: "Sokha", actualAttendanceCount: -2 },
      { name: "Sokha", expectedAttendanceStatus: "INVALID" },
      { name: "Sokha", actualAttendanceStatus: "INVALID" },
      { name: "Sokha", eventId: randomUUID() },
      { name: "Sokha", categoryId: "not-a-uuid" },
      { name: "Sokha", archivedAt: new Date().toISOString() },
    ];

    for (const payload of invalidPayloads) {
      await expect(service.create(eventId, payload, actorId, correlationId)).rejects.toThrow(
        UnprocessableEntityException,
      );
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects empty or invalid updates and invalid cursors", async () => {
    const transaction = jest.fn();
    const service = new GuestService({ $transaction: transaction } as unknown as PrismaClient);
    const eventId = randomUUID();
    const guestId = randomUUID();

    await expect(
      service.update(eventId, guestId, { expectedVersion: 1 }, randomUUID(), randomUUID()),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(
      service.update(
        eventId,
        guestId,
        { expectedVersion: 1, name: "   " },
        randomUUID(),
        randomUUID(),
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(service.list(eventId, { cursor: "bad-cursor" })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.list(eventId, {
        sort: "name_asc",
        cursor: encodeGuestCursor(new Date(), randomUUID()),
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(service.list(eventId, { sort: "unknown_sort" })).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(service.list(eventId, { limit: 101 })).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(service.findDuplicateHints(eventId, {})).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("writes redacted outbox events on create and enforces 404 vs 409 on cross-event/archived updates", async () => {
    const outboxCreate = jest.fn().mockResolvedValue({});
    const guestCreate = jest.fn().mockImplementation(async ({ data }) => ({
      ...data,
      categoryId: null,
      archivedAt: null,
      version: 1,
      createdAt: new Date("2026-12-14T05:00:00.000Z"),
      updatedAt: new Date("2026-12-14T05:00:00.000Z"),
    }));
    const guestUpdateMany = jest.fn();
    const guestFindFirst = jest.fn();

    const db = {
      $transaction: jest.fn(async (cb) =>
        cb({
          guest: {
            create: guestCreate,
            updateMany: guestUpdateMany,
            findFirst: guestFindFirst,
          },
          outboxEvent: { create: outboxCreate },
        }),
      ),
    } as unknown as PrismaClient;

    const service = new GuestService(db);
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    const created = await service.create(
      eventId,
      {
        name: "  Vanna   Kim  ",
        phone: "+855 12 345 678",
        email: "Vanna@Example.Test",
        companionCount: 2,
        expectedAttendanceStatus: "ACCEPTED",
        actualAttendanceStatus: "UNKNOWN",
      },
      actorId,
      correlationId,
    );

    expect(created.normalizedName).toBe("vanna kim");
    expect(created.email).toBe("vanna@example.test");
    expect(created.archivedAt).toBeNull();
    const outboxArg = outboxCreate.mock.calls[0]?.[0] as { data: { payloadJson: unknown } };
    expect(JSON.stringify(outboxArg.data.payloadJson)).not.toContain("Vanna");
    expect(JSON.stringify(outboxArg.data.payloadJson)).not.toContain("345 678");

    // Cross-event guest returns 404
    guestUpdateMany.mockResolvedValueOnce({ count: 0 });
    guestFindFirst.mockResolvedValueOnce(null);
    await expect(
      service.update(
        randomUUID(),
        created.id,
        { expectedVersion: 1, name: "New" },
        actorId,
        correlationId,
      ),
    ).rejects.toThrow(NotFoundException);

    // Archived or stale guest returns 409
    guestUpdateMany.mockResolvedValueOnce({ count: 0 });
    guestFindFirst.mockResolvedValueOnce({ id: created.id });
    await expect(
      service.archive(eventId, created.id, { expectedVersion: 1 }, actorId, correlationId),
    ).rejects.toThrow(ConflictException);
  });

  it("rejects missing/cross-event and archived categories when creating guests", async () => {
    const guestCategoryFindFirst = jest.fn();
    const db = {
      $transaction: jest.fn(async (cb) =>
        cb({
          guestCategory: { findFirst: guestCategoryFindFirst },
        }),
      ),
    } as unknown as PrismaClient;
    const service = new GuestService(db);

    guestCategoryFindFirst.mockResolvedValueOnce(null);
    await expect(
      service.create(
        randomUUID(),
        { name: "Guest", categoryId: randomUUID() },
        randomUUID(),
        randomUUID(),
      ),
    ).rejects.toThrow(NotFoundException);

    guestCategoryFindFirst.mockResolvedValueOnce({ id: randomUUID(), archivedAt: new Date() });
    await expect(
      service.create(
        randomUUID(),
        { name: "Guest", categoryId: randomUUID() },
        randomUUID(),
        randomUUID(),
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("computes advisory duplicate match reasons without blocking creation", async () => {
    const peerId = randomUUID();
    const db = {
      guest: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: peerId,
            name: "Sokha Dara",
            normalizedName: "sokha dara",
            phone: "+855 12 345 678",
            email: "sokha@example.test",
          },
        ]),
      },
    } as unknown as PrismaClient;

    const service = new GuestService(db);
    const result = await service.findDuplicateHints(randomUUID(), {
      name: "  SOKHA   dara ",
      phone: "+855-12-345-678",
      email: "SOKHA@EXAMPLE.TEST",
    });

    expect(result.meta.hasDuplicates).toBe(true);
    expect(result.data).toEqual([
      {
        id: peerId,
        name: "Sokha Dara",
        phone: "+855 12 345 678",
        email: "sokha@example.test",
        matchReasons: ["NAME", "PHONE", "EMAIL"],
      },
    ]);
  });

  it("neutralizes spreadsheet formula triggers and serializes event-scoped guest exports", async () => {
    expect(formatNeutralizedCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(formatNeutralizedCsvCell("  -2+3")).toBe("'  -2+3");
    expect(formatNeutralizedCsvCell("@SUM(1,1)")).toBe('"\'@SUM(1,1)"');
    expect(formatNeutralizedCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(formatNeutralizedCsvCell("\t=1+1")).toBe("'\t=1+1");
    expect(formatNeutralizedCsvCell('=HYPERLINK("https://evil.test","x")')).toBe(
      '"\'=HYPERLINK(""https://evil.test"",""x"")"',
    );
    expect(formatNeutralizedCsvCell("+855 12 111 222")).toBe("'+855 12 111 222");
    expect(formatNeutralizedCsvCell("Sokha Chanthou")).toBe("Sokha Chanthou");

    const eventId = randomUUID();
    const guestId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();
    const categoryId = randomUUID();
    const now = new Date("2026-12-14T08:00:00.000Z");

    const findMany = jest.fn().mockResolvedValue([
      {
        id: guestId,
        eventId,
        name: "=CMD|calc",
        normalizedName: "=cmd|calc",
        phone: "+855 12 111 222",
        email: "evil@example.test",
        address: "@addr",
        relationship: "-friend",
        categoryId,
        category: { id: categoryId, name: "=Cat" },
        groupMemberships: [{ group: { id: randomUUID(), name: "+VIP" } }],
        companionCount: 1,
        expectedAttendanceStatus: "ACCEPTED",
        actualAttendanceCount: 2,
        actualAttendanceStatus: "ATTENDED",
        notes: "\t=SUM(A1:A2)",
        archivedAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    const outboxCreate = jest.fn().mockResolvedValue({ id: randomUUID() });
    const service = new GuestService({
      guest: { findMany },
      outboxEvent: { create: outboxCreate },
    } as unknown as PrismaClient);

    await expect(
      service.exportCsv(eventId, { format: "xlsx" }, actorId, correlationId),
    ).rejects.toThrow(UnprocessableEntityException);
    await expect(service.exportCsv(eventId, { limit: 25 }, actorId, correlationId)).rejects.toThrow(
      UnprocessableEntityException,
    );

    const exported = await service.exportCsv(
      eventId,
      { q: "cmd", categoryId, expectedAttendanceStatus: "ACCEPTED" },
      actorId,
      correlationId,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          eventId,
          archivedAt: null,
          categoryId,
          expectedAttendanceStatus: "ACCEPTED",
        }),
      }),
    );
    expect(exported.exportedCount).toBe(1);
    expect(exported.csv.startsWith("\uFEFFid,name,")).toBe(true);
    expect(exported.csv).toContain("'=CMD|calc");
    expect(exported.csv).toContain("'+855 12 111 222");
    expect(exported.csv).toContain("'@addr");
    expect(exported.csv).toContain("'-friend");
    expect(exported.csv).toContain("'=Cat");
    expect(exported.csv).toContain("'+VIP");
    expect(exported.csv).toContain("'\t=SUM(A1:A2)");

    expect(outboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "guest.exported",
          eventIdScope: eventId,
          payloadJson: expect.objectContaining({
            actorId,
            eventIdScope: eventId,
            format: "csv",
            exportedCount: 1,
          }),
        }),
      }),
    );
    const outboxPayload = JSON.stringify(outboxCreate.mock.calls[0]?.[0]?.data?.payloadJson ?? {});
    expect(outboxPayload).not.toContain("evil@example.test");
    expect(outboxPayload).not.toContain("=CMD|calc");
    expect(serializeGuestsCsv([])).toBe(
      "\uFEFFid,name,phone,email,address,relationship,category,groups,companionCount,expectedAttendanceStatus,actualAttendanceStatus,actualAttendanceCount,notes,archivedAt,createdAt,updatedAt\r\n",
    );
  });
});
