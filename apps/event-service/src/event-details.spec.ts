import { randomUUID } from "node:crypto";
import { UnprocessableEntityException } from "@nestjs/common";
import type { PrismaClient } from "../generated/prisma/index.js";
import { EventDetails } from "./event-details.js";

describe("WG-S3-03 strict updates", () => {
  const transaction = jest.fn();
  const details = new EventDetails({ $transaction: transaction } as unknown as PrismaClient);
  it.each([
    {},
    { ownerId: randomUUID() },
    { title: " " },
    { coupleNames: [" "] },
    { timezone: "Not/AZone" },
    { timezone: "+07:00" },
    { startsAt: "2027-02-29T10:00:00Z" },
    { startsAt: "2027-02-28T10:00:00" },
    { coverFileId: randomUUID() },
    { eventId: randomUUID() },
    { contact: "a\0b" },
  ])("rejects invalid metadata %j before writes", async (patch) => {
    await expect(
      details.update(
        randomUUID(),
        "metadata",
        { expectedVersion: 1, ...patch },
        randomUUID(),
        randomUUID(),
      ),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([
    { allowedCurrencies: [] },
    { allowedCurrencies: ["USD", "USD"] },
    { allowedCurrencies: ["EUR"] },
    { allowedCurrencies: ["KHR"], precisionPolicy: { KHR: 2 } },
  ])("rejects invalid settings %j", async (patch) => {
    await expect(
      details.update(
        randomUUID(),
        "settings",
        { expectedVersion: 1, ...patch },
        randomUUID(),
        randomUUID(),
      ),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
