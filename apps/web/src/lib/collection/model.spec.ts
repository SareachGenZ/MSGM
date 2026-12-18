import { randomUUID } from "node:crypto";
import { collectionRoute, summary } from "./model";
const id = randomUUID();
it("allows only supported collection actions on UUID paths", () => {
  for (const parts of [
    [".."],
    [id, "summary", "extra"],
    [id, "assignments", ".."],
    [id, "remove"],
  ]) {
    for (const method of ["GET", "POST", "DELETE"])
      expect(collectionRoute(method, parts)).toBeUndefined();
  }
  expect(collectionRoute("GET", [id, "summary"])?.kind).toBe("summary");
  expect(collectionRoute("POST", [id, "summary"])).toBeUndefined();
});
it("requires a version and nonblank reason without actor overrides", () => {
  const route = collectionRoute("POST", [id, "reopen"]);
  if (route?.kind !== "write") throw Error("Missing reopen");
  const valid = { expectedVersion: 2, reason: " Late arrivals " };
  expect(route.body.parse(valid)).toEqual({ ...valid, reason: "Late arrivals" });
  for (const body of [
    { reason: "test" },
    { ...valid, reason: " " },
    { ...valid, actorId: id },
    { ...valid, expectedVersion: 0 },
  ])
    expect(route.body.safeParse(body).success).toBe(false);
});
it("preserves exact amounts and rejects estimates in cash columns", () => {
  const row = {
    type: "CASH",
    status: "PENDING",
    currency: "USD",
    amount: "9999999999999999.95",
    count: 3,
  };
  const data = { eventId: randomUUID(), sessionId: id, rows: [row] };
  expect(summary.parse(data)).toEqual(data);
  expect(summary.safeParse({ ...data, rows: [{ ...row, type: "PHYSICAL" }] }).success).toBe(false);
});
