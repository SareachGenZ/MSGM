import { randomUUID } from "node:crypto";
import { filtersSchema, authoritySchema } from "./summary.js";

it.each([
  { eventId: randomUUID() },
  { limit: "101" },
  { limit: "0" },
  { offset: "-1" },
  { from: "2026-02-29" },
  { from: "2026-12-19", to: "2026-12-18" },
  { currency: "EUR" },
  { type: ["CASH", "OTHER"] },
])("rejects invalid filters %j", (input) => {
  expect(filtersSchema.safeParse(input).success).toBe(false);
});
it("accepts only one exact cash total per currency", () => {
  const usd = { currency: "USD", verifiedCount: 1, verifiedTotal: "8.10" };
  const khr = { currency: "KHR", verifiedCount: 0, verifiedTotal: "0" };
  const valid = { eventId: randomUUID(), snapshotAt: new Date().toISOString(), totals: [usd, khr] };
  expect(authoritySchema.safeParse(valid).success).toBe(true);
  for (const totals of [
    [usd],
    [usd, usd],
    [{ ...usd, verifiedTotal: "8.1" }, khr],
    [usd, { ...khr, verifiedTotal: "0.00" }],
  ]) {
    expect(authoritySchema.safeParse({ ...valid, totals }).success).toBe(false);
  }
});
