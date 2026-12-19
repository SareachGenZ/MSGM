import { randomUUID } from "node:crypto";
import { parseProjection, routingKeys } from "./projections.js";

const eventIdScope = randomUUID();
const giftId = randomUUID();
const time = new Date().toISOString();
const event = {
  eventId: randomUUID(),
  eventIdScope,
  aggregateId: giftId,
  aggregateVersion: 2,
  eventType: "gift.verified",
  schemaVersion: 1,
  correlationId: randomUUID(),
  occurredAt: time,
  payload: {
    giftId,
    version: 2,
    eventIdScope,
    collectorId: randomUUID(),
    guestId: randomUUID(),
    type: "CASH",
    status: "VERIFIED",
    collectedAt: time,
    categoryId: null,
    categoryNameSnapshot: null,
    currency: "KHR",
    effectiveAmount: "4201",
    estimateAmount: null,
    estimateCurrency: null,
    notes: "private",
  },
};

it("keeps the exact KHR amount and drops private fields", () => {
  const { projection } = parseProjection(event);
  expect(projection.data).toMatchObject({ eventId: eventIdScope, effectiveAmount: "4201" });
  expect(projection.data).not.toHaveProperty("notes");
});

it.each([
  { effectiveAmount: "1.2" },
  { effectiveAmount: 4201 },
  { effectiveAmount: "0" },
  { giftId: randomUUID() },
  { eventIdScope: randomUUID() },
  { version: 3 },
  { status: "REJECTED" },
  { estimateAmount: "3", estimateCurrency: "USD" },
])("rejects inconsistent gift payload %j", (changes) => {
  expect(() => parseProjection({ ...event, payload: { ...event.payload, ...changes } })).toThrow();
});

it("separates physical estimates from cash", () => {
  const payload = {
    ...event.payload,
    type: "PHYSICAL",
    currency: null,
    effectiveAmount: null,
    estimateCurrency: "USD",
    estimateAmount: "3.20",
  };
  expect(parseProjection({ ...event, payload }).projection.data).toMatchObject({
    effectiveAmount: null,
    estimateAmount: "3.20",
  });
});

it("excludes proposals and rejects unknown schemas", () => {
  expect(routingKeys).not.toContain("gift.correction_proposed");
  expect(() => parseProjection({ ...event, schemaVersion: 2 })).toThrow();
});
