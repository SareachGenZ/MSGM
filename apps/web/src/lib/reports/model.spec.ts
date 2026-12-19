import { amount, filters, querySchema, exportSchema } from "./model";

it("groups decimal strings without losing minor units", () => {
  expect(amount("9007199254740993.10")).toBe("9,007,199,254,740,993.10");
  expect(amount("4201")).toBe("4,201");
});
it("keeps pagination out of full-report exports", () => {
  const page = { groupBy: "date", status: "VERIFIED", offset: "12", limit: "12" };
  expect(querySchema.safeParse(page).success).toBe(true);
  expect(
    exportSchema.safeParse({
      reportType: "SUMMARY",
      format: "CSV",
      timezone: "Asia/Phnom_Penh",
      filters: page,
    }).success,
  ).toBe(false);
});
it.each([
  { eventId: "another" },
  { type: "CARD" },
  { from: "2026-02-30" },
  { categoryId: "123" },
  { currency: "EUR" },
])("rejects an invalid or unscoped filter %j", (value) => {
  expect(filters.safeParse(value).success).toBe(false);
});
