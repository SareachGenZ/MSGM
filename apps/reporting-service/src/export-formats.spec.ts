import { renderExport } from "./export-formats.js";

const generatedAt = new Date("2026-12-18T15:00:00Z");
const sample: Parameters<typeof renderExport>[0] = {
  eventId: "5128f481-9f20-4a80-9cf8-559e30bb072a",
  timezone: "Asia/Phnom_Penh",
  filters: { groupBy: "category", limit: 50, offset: 0, q: 'Family & "Friends"' },
  freshness: {
    status: "RECONCILED",
    lastGiftAppliedAt: generatedAt,
    checkedAt: generatedAt.toISOString(),
    sourceWatermark: "a".repeat(64),
  },
  reconciliation: {
    scope: "EVENT_VERIFIED_CASH",
    totals: [],
    snapshotAt: generatedAt.toISOString(),
  },
  verifiedCount: 1,
  verifiedCash: { USD: "8.10", KHR: "0" },
  nextOffset: null,
  rows: [
    {
      dimension: "=1+1",
      status: "VERIFIED",
      type: "CASH",
      currency: "USD",
      count: 1,
      verifiedAmount: "8.10",
      estimateAmount: null,
      unknownEstimates: 0,
    },
  ],
};

it("quotes CSV and neutralizes formula-like fields", () => {
  const csv = renderExport(sample, "CSV", generatedAt).toString();
  expect(csv).toContain(`"'=1+1","VERIFIED","CASH","USD","1","8.10"`);
  expect(csv).toContain(generatedAt.toISOString());
});
it("writes text cells without formulas and escapes XML", () => {
  const book = renderExport(sample, "XLSX", generatedAt).toString();
  expect(book).toContain('t="inlineStr"');
  expect(book).toContain("Family &amp;");
  expect(book).not.toContain("<f>");
});
it("includes rows after the first page and repeats PDF column headings", () => {
  const first = sample.rows[0];
  if (!first) throw new Error("Missing report sample");
  const rows = Array.from({ length: 120 }, (_, i) => ({
    ...first,
    dimension: String(i),
  }));
  const pdf = renderExport({ ...sample, rows }, "PDF", generatedAt).toString();
  expect(pdf.match(/8\.10/g)).toHaveLength(120);
  expect(pdf.match(/Verified cash +Estimate/g)?.length ?? 0).toBeGreaterThan(1);
});
it("refuses paginated results", () => {
  expect(() => renderExport({ ...sample, nextOffset: 50 }, "CSV", generatedAt)).toThrow(
    "Incomplete snapshot",
  );
});
