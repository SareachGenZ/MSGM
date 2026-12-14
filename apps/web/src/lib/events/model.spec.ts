import { localDateTime, toInstant, nextStatus } from "./model";
it("keeps the wedding time independent of the device time zone", () => {
  expect(toInstant("2027-03-04T00:30", "Asia/Phnom_Penh")).toBe("2027-03-03T17:30:00.000Z");
  expect(localDateTime("2027-03-03T17:30:00Z", "Asia/Phnom_Penh")).toBe("2027-03-04T00:30:00");
  expect(toInstant("2027-03-04T00:30", "Asia/Kathmandu")).toBe("2027-03-03T18:45:00.000Z");
});
it.each([
  ["2027-02-29T10:00", "UTC"],
  ["2027-03-14T02:30", "America/New_York"],
  ["2027-11-07T01:30", "America/New_York"],
  ["2027-01-01T12:00", "Not/AZone"],
])("rejects invalid or ambiguous %s in %s", (date, zone) =>
  expect(toInstant(date, zone)).toBeNull(),
);
it("offers only reopening for archives and no actions for cancelled weddings", () => {
  expect(nextStatus.ARCHIVED).toBe("COMPLETED");
  expect(nextStatus.CANCELLED).toBeUndefined();
});
