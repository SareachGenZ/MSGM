import { loadWeddings, series, dashboardSchema } from "./dashboard";
const id = "10000000-0000-4000-8000-000000000001";
const second = "20000000-0000-4000-8000-000000000002";
const startsAt = "2026-12-18T00:00:00Z";
const item = { id, title: "A", status: "UPCOMING", startsAt };

it("includes every distinct readable wedding and puts active events first", async () => {
  const list = await loadWeddings(async (after) =>
    after
      ? { data: [item, { ...item, id: second, status: "ACTIVE" }], meta: { nextCursor: null } }
      : { data: [item], meta: { nextCursor: id } },
  );
  expect(list.map((w) => w.id)).toEqual([second, id]);
});
it("rejects a repeating cursor", async () => {
  await expect(loadWeddings(async () => ({ data: [], meta: { nextCursor: id } }))).rejects.toThrow(
    "cursor",
  );
});
const day = {
  records: 4,
  cash: 2,
  physical: 1,
  verified: 2,
  awaitingVerification: 1,
  date: "2026-12-18",
};
const base = { eventId: id, timezone: "Asia/Phnom_Penh", checkedAt: startsAt };
const gifts = {
  ...day,
  recentActivity: [],
  recentCollections: [],
  freshness: { status: "UNCONFIRMED", lastGiftAppliedAt: null },
};
it("retains exact cash strings and scales each currency independently", () => {
  const verifiedCash = { USD: "9007199254740993.01", KHR: "100" };
  const data = dashboardSchema.parse({
    ...base,
    gifts: {
      ...gifts,
      verifiedCash,
      trend: [
        { ...day, verifiedCash },
        { ...day, date: "2026-12-19", verifiedCash: { USD: "0.00", KHR: "200" } },
      ],
    },
  });
  if (!data.gifts) throw new Error("Missing gifts");
  expect(series(data.gifts, "USD").map((r) => r.width)).toEqual([100, 0]);
  expect(series(data.gifts, "USD")[0]?.value).toBe(verifiedCash.USD);
  expect(series(data.gifts, "KHR").map((r) => r.width)).toEqual([50, 100]);
});
it("keeps restricted data absent and rejects accidental daily disclosures", () => {
  expect(dashboardSchema.parse(base)).toEqual(base);
  const data = dashboardSchema.parse({ ...base, gifts: { ...gifts, trend: [day] } });
  if (!data.gifts) throw new Error("Missing gifts");
  expect(series(data.gifts, "records")[0]?.value).toBe("4");
  const restricted = data.gifts;
  expect(() => series(restricted, "KHR")).toThrow();
  expect(
    dashboardSchema.safeParse({
      ...base,
      gifts: { ...gifts, trend: [{ ...day, verifiedCash: { USD: "1.00", KHR: "0" } }] },
    }).success,
  ).toBe(false);
});
