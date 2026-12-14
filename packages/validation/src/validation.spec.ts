import {
  createGiftRequestSchema,
  giftRequestForCurrencies,
  cursorPaginationQuerySchema,
  giftDecisionRequestSchema,
  sanitizeSpreadsheetCell,
  uploadIntentRequestSchema,
  validateCurrencyAmount,
} from "./index.js";

describe("@wgms/validation", () => {
  const validIds = {
    guestId: "11111111-1111-4111-8111-111111111111",
    sessionId: "22222222-2222-4222-8222-222222222222",
  };
  const base = { ...validIds, collectedAt: "2026-12-10T10:00:00Z" };
  const cash = { ...base, type: "CASH", currency: "USD", amount: "1" };

  it.each([
    ["KHR", "1", "1"],
    ["KHR", "400000000", "400000000"],
    ["USD", "0.01", "0.01"],
    ["USD", "1", "1.00"],
    ["USD", "1.2", "1.20"],
    ["USD", "100000.00", "100000.00"],
  ])("returns canonical %s strings for %s", (currency, amount, expected) => {
    expect(createGiftRequestSchema.parse({ ...cash, amount, currency })).toEqual({
      ...cash,
      currency,
      amount: expected,
    });
  });

  it.each([
    1,
    true,
    null,
    [],
    {},
    "",
    "0.00",
    "01",
    ".5",
    "1.",
    "+1",
    "-1",
    "1e2",
    "0x10",
    " 1",
    "1\n",
    "1,000",
    "1.000",
    "100000.01",
    "NaN",
    "Infinity",
  ])("rejects invalid USD input %p without coercion or rounding", (amount) => {
    expect(createGiftRequestSchema.safeParse({ ...cash, amount }).success).toBe(false);
  });

  it("rejects unsupported codes, excessive length and fractional KHR", () => {
    for (const currency of ["usd", "EUR", "constructor", null, 1]) {
      expect(createGiftRequestSchema.safeParse({ ...cash, currency }).success).toBe(false);
    }
    for (const amount of ["1.0", "400000001", "9".repeat(100000)]) {
      expect(createGiftRequestSchema.safeParse({ ...cash, currency: "KHR", amount }).success).toBe(
        false,
      );
    }
  });

  it.each(["PHYSICAL", "OTHER"])("keeps %s estimates separate from cash", (type) => {
    const item = { ...base, type, description: "Item" };
    const estimate = { ...item, estimateCurrency: "USD", estimateAmount: "2.5" };
    const usd = giftRequestForCurrencies(["USD"]);
    expect(usd.parse(item)).toEqual(item);
    expect(usd.parse(estimate)).toEqual({ ...estimate, estimateAmount: "2.50" });
    expect(usd.safeParse({ ...estimate, estimateAmount: "2.501" }).success).toBe(false);
    expect(usd.safeParse({ ...item, amount: "5", currency: "USD" }).success).toBe(false);
    expect(giftRequestForCurrencies(["KHR"]).safeParse(estimate).success).toBe(false);
  });

  it("checks event currency settings independently for each request", () => {
    expect(giftRequestForCurrencies(["KHR"]).safeParse(cash).success).toBe(false);
    expect(giftRequestForCurrencies([]).safeParse(cash).success).toBe(false);
    expect(giftRequestForCurrencies(["USD"]).safeParse(cash).success).toBe(true);
  });

  it("enforces exact KHR and USD precision and max bounds", () => {
    expect(validateCurrencyAmount("100.5", "USD")).toEqual({ ok: true, canonical: "100.50" });
    expect(validateCurrencyAmount("100.555", "USD").ok).toBe(false);
    expect(validateCurrencyAmount("100000.01", "USD").ok).toBe(false);
    expect(validateCurrencyAmount("200000", "KHR")).toEqual({ ok: true, canonical: "200000" });
    expect(validateCurrencyAmount("200000.5", "KHR").ok).toBe(false);
    expect(validateCurrencyAmount("400000001", "KHR").ok).toBe(false);
    expect(validateCurrencyAmount("0", "USD").ok).toBe(false);
  });

  it("rejects unexpected fields on strict gift submission", () => {
    const res = createGiftRequestSchema.safeParse({
      ...validIds,
      type: "CASH",
      amount: "50.00",
      currency: "USD",
      collectedAt: "2026-12-10T10:00:00Z",
      collectorId: "33333333-3333-4333-8333-333333333333", // unexpected server-derived field
    });
    expect(res.success).toBe(false);
  });

  it("accepts physical gift with unknown estimate (omitted) and rejects mismatched estimate pair", () => {
    expect(
      createGiftRequestSchema.safeParse({
        ...validIds,
        type: "PHYSICAL",
        description: "Gold wedding bracelet",
        collectedAt: "2026-12-10T10:00:00Z",
      }).success,
    ).toBe(true);

    expect(
      createGiftRequestSchema.safeParse({
        ...validIds,
        type: "PHYSICAL",
        description: "Gold wedding bracelet",
        estimateAmount: "500.00",
        collectedAt: "2026-12-10T10:00:00Z",
      }).success,
    ).toBe(false);
  });

  it("requires reason when rejecting or requesting correction", () => {
    expect(
      giftDecisionRequestSchema.safeParse({
        expectedVersion: 1,
        decision: "VERIFY",
        reason: null,
      }).success,
    ).toBe(true);

    expect(
      giftDecisionRequestSchema.safeParse({
        expectedVersion: 1,
        decision: "REJECT",
        reason: null,
      }).success,
    ).toBe(false);
  });

  it("enforces bounded pagination and upload limits", () => {
    expect(cursorPaginationQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(cursorPaginationQuerySchema.safeParse({ limit: 101 }).success).toBe(false);

    expect(
      uploadIntentRequestSchema.safeParse({
        ownerType: "GIFT",
        mimeType: "image/jpeg",
        sizeBytes: 10 * 1024 * 1024,
        checksumSha256: "a".repeat(64),
      }).success,
    ).toBe(true);

    expect(
      uploadIntentRequestSchema.safeParse({
        ownerType: "GIFT",
        mimeType: "image/jpeg",
        sizeBytes: 10 * 1024 * 1024 + 1,
        checksumSha256: "a".repeat(64),
      }).success,
    ).toBe(false);
  });

  it("neutralizes spreadsheet formula injection", () => {
    expect(sanitizeSpreadsheetCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell("+1234")).toBe("'+1234");
    expect(sanitizeSpreadsheetCell(" -100")).toBe("' -100");
    expect(sanitizeSpreadsheetCell("@cmd")).toBe("'@cmd");
    expect(sanitizeSpreadsheetCell("Sok Dara")).toBe("Sok Dara");
  });
});
