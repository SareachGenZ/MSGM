import { randomUUID } from "node:crypto";
import type { DecisionAttempt } from "./model";
import { submitGiftDecision } from "./queries";

const scope = { eventId: randomUUID(), partition: "test-partition" };
const giftId = randomUUID();
const attempt: DecisionAttempt = {
  key: randomUUID(),
  giftId,
  body: {
    expectedVersion: 1,
    decision: "VERIFY",
    reason: null,
  },
};

const receipt = {
  eventId: scope.eventId,
  giftId,
  commandId: randomUUID(),
  version: 2,
  status: "VERIFIED",
  decidedAt: "2026-12-15T02:00:00Z",
};

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

it("preserves exact idempotency-key and payload on retry after lost response", async () => {
  const mockFetch = jest
    .fn()
    .mockRejectedValueOnce(new Error("network drop"))
    .mockResolvedValueOnce(Response.json({ data: receipt }, { status: 200 }));
  global.fetch = mockFetch;

  expect(await submitGiftDecision(scope, attempt)).toEqual({ state: "unknown" });
  expect(await submitGiftDecision(scope, attempt)).toEqual({ state: "decided", data: receipt });

  for (const [, init] of mockFetch.mock.calls) {
    expect(init.headers["idempotency-key"]).toBe(attempt.key);
    expect(init.headers["x-wgms-partition"]).toBe(scope.partition);
    expect(init.body).toBe(JSON.stringify(attempt.body));
  }
});

it.each([
  { eventId: randomUUID() },
  { giftId: randomUUID() },
  { version: 1 },
  { status: "REJECTED" },
])("treats mismatched decision receipt %o as unknown", async (patch) => {
  global.fetch = jest
    .fn()
    .mockResolvedValue(Response.json({ data: { ...receipt, ...patch } }, { status: 200 }));

  expect(await submitGiftDecision(scope, attempt)).toEqual({ state: "unknown" });
});

it("returns denied with status 409 on version conflict", async () => {
  global.fetch = jest.fn().mockResolvedValue(Response.json({}, { status: 409 }));

  expect(await submitGiftDecision(scope, attempt)).toEqual({ state: "denied", status: 409 });
});
