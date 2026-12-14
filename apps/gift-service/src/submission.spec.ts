import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import { GiftSubmission, type CheckSubmissionAccess } from "./submission.js";

const context = {
  eventId: randomUUID(),
  actorId: randomUUID(),
  correlationId: randomUUID(),
  idempotencyKey: randomUUID(),
};
const draft = {
  guestId: randomUUID(),
  sessionId: randomUUID(),
  collectedAt: "2026-12-14T01:00:00Z",
  type: "CASH",
  amount: "1.20",
  currency: "USD",
};
const access: CheckSubmissionAccess = async (scope) => ({ ...scope, allowedCurrencies: ["USD"] });

function fixture() {
  const transaction = jest.fn().mockRejectedValue(
    new Prisma.PrismaClientKnownRequestError("write conflict", {
      code: "P2034",
      clientVersion: Prisma.prismaVersion.client,
    }),
  );
  const check = jest.fn(access);
  const service = new GiftSubmission(
    { $transaction: transaction } as unknown as PrismaClient,
    check,
  );
  return { service, transaction, check };
}

it("bounds transaction retries and rechecks access before each attempt", async () => {
  const { service, transaction, check } = fixture();
  await expect(service.submit(context, draft)).rejects.toMatchObject({ status: 503 });
  expect(transaction).toHaveBeenCalledTimes(3);
  expect(check).toHaveBeenCalledTimes(3);
});

it("stops retrying after access is revoked", async () => {
  const { service, transaction, check } = fixture();
  check.mockImplementationOnce(access).mockResolvedValueOnce(null);
  await expect(service.submit(context, draft)).rejects.toMatchObject({ status: 403 });
  expect(transaction).toHaveBeenCalledTimes(1);
});

it("does not start writes for disabled currencies or unsupported attachments", async () => {
  const { service, transaction } = fixture();
  await expect(
    service.submit(context, { ...draft, amount: "1", currency: "KHR" }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    service.submit(context, {
      guestId: draft.guestId,
      sessionId: draft.sessionId,
      collectedAt: draft.collectedAt,
      type: "PHYSICAL",
      description: "Item",
      fileIds: [randomUUID()],
    }),
  ).rejects.toMatchObject({ status: 422 });
  expect(transaction).not.toHaveBeenCalled();
});
