import { randomUUID } from "node:crypto";
import { ConflictException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import type { PrismaClient } from "../generated/prisma/index.js";
import { GuestTaxonomyService } from "./guest-taxonomy.service.js";

describe("WG-S4-02 GuestTaxonomyService validation, reference policy and cross-event checks", () => {
  it("rejects invalid category and group inputs before touching the database", async () => {
    const transaction = jest.fn();
    const service = new GuestTaxonomyService({
      $transaction: transaction,
    } as unknown as PrismaClient);
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    await expect(
      service.createCategory(eventId, { name: "   " }, actorId, correlationId),
    ).rejects.toThrow(UnprocessableEntityException);
    await expect(
      service.updateCategory(eventId, randomUUID(), { expectedVersion: 1 }, actorId, correlationId),
    ).rejects.toThrow(UnprocessableEntityException);
    await expect(
      service.createGroup(eventId, { name: "VIP", eventId: randomUUID() }, actorId, correlationId),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("blocks deleting a category referenced by guests and rejects archived guest group membership", async () => {
    const categoryId = randomUUID();
    const groupId = randomUUID();
    const guestId = randomUUID();
    const eventId = randomUUID();
    const actorId = randomUUID();
    const correlationId = randomUUID();

    const guestFindFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: guestId, archivedAt: new Date() });
    const db = {
      $transaction: jest.fn(async (cb) =>
        cb({
          guestCategory: {
            findFirst: jest.fn().mockResolvedValue({ id: categoryId, version: 1 }),
          },
          guestGroup: {
            findFirst: jest.fn().mockResolvedValue({ id: groupId }),
          },
          guest: {
            count: jest.fn().mockResolvedValue(2),
            findFirst: guestFindFirst,
          },
        }),
      ),
    } as unknown as PrismaClient;

    const service = new GuestTaxonomyService(db);

    await expect(
      service.deleteCategory(eventId, categoryId, { expectedVersion: 1 }, actorId, correlationId),
    ).rejects.toThrow(ConflictException);

    // Cross-event guest returns 404
    await expect(
      service.addGroupMember(eventId, groupId, guestId, actorId, correlationId),
    ).rejects.toThrow(NotFoundException);

    // Archived guest returns 409
    await expect(
      service.addGroupMember(eventId, groupId, guestId, actorId, correlationId),
    ).rejects.toThrow(ConflictException);
  });
});
