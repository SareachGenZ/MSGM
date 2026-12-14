import { sendGift } from "./queries";
import type { Attempt } from "./model";
import { randomUUID } from "node:crypto";
const scope = { eventId: randomUUID(), partition: "test" };
const attempt: Attempt = {
  key: randomUUID(),
  body: {
    guestId: randomUUID(),
    sessionId: randomUUID(),
    type: "CASH",
    amount: "12.50",
    currency: "USD",
    collectedAt: new Date().toISOString(),
  },
};
const receipt = {
  ...attempt.body,
  id: randomUUID(),
  reference: "G-test",
  eventId: scope.eventId,
  status: "PENDING",
  version: 1,
  categoryId: null,
};
const original = global.fetch;
afterEach(() => {
  global.fetch = original;
});
it("preserves the exact key and payload after a lost acknowledgement", async () => {
  const request = jest
    .fn()
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce(Response.json({ data: receipt }, { status: 201 }));
  global.fetch = request;
  expect(await sendGift(scope, attempt)).toEqual({ state: "unknown" });
  expect(await sendGift(scope, attempt)).toEqual({ state: "saved", data: receipt });
  for (const [, options] of request.mock.calls) {
    expect(options.headers["idempotency-key"]).toBe(attempt.key);
    expect(options.body).toBe(JSON.stringify(attempt.body));
  }
});
it.each([
  { eventId: randomUUID() },
  { guestId: randomUUID() },
  { amount: "100.00" },
  { status: "VERIFIED" },
  { reference: "" },
])("does not confirm a mismatched receipt %o", async (patch) => {
  global.fetch = jest
    .fn()
    .mockResolvedValue(Response.json({ data: { ...receipt, ...patch } }, { status: 201 }));
  expect(await sendGift(scope, attempt)).toEqual({ state: "unknown" });
});
it("does not treat a conflict as success", async () => {
  global.fetch = jest.fn().mockResolvedValue(Response.json({}, { status: 409 }));
  expect(await sendGift(scope, attempt)).toEqual({ state: "denied", status: 409 });
});
