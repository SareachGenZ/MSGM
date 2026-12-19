import { defaultEnabled, page, permittedKinds, preference } from "./inbox.js";

it("separates account preferences from per-wedding access", () => {
  expect(permittedKinds([])).toEqual([]);
  expect(permittedKinds(["events.read"])).toEqual(["EVENT_CREATED"]);
  expect(permittedKinds(["invitations.manage"])).toEqual(["INVITATION_DELIVERY"]);
  expect(permittedKinds(["rsvp.read"])).toEqual(["RSVP_SUBMITTED"]);
  expect(permittedKinds(["gifts.read"])).toEqual([
    "GIFT_SUBMITTED",
    "GIFT_VERIFIED",
    "GIFT_REJECTED",
  ]);
});
it("defaults to in-app only and accepts versioned changes", () => {
  expect(defaultEnabled("IN_APP")).toBe(true);
  expect(defaultEnabled("EMAIL")).toBe(false);
  const valid = { channel: "EMAIL", kind: "RSVP_SUBMITTED", enabled: true, expectedVersion: 0 };
  expect(preference.parse(valid)).toEqual(valid);
  for (const extra of [
    { expectedVersion: -1 },
    { kind: "OTHER" },
    { channel: "SMS" },
    { enabled: "false" },
    { userId: "override" },
  ])
    expect(preference.safeParse({ ...valid, ...extra }).success).toBe(false);
});
it("bounds pages and rejects arbitrary recipient and scope filters", () => {
  expect(page.parse({})).toEqual({ limit: 25 });
  expect(page.parse({ limit: "100", unread: "true" })).toEqual({ limit: 100, unread: "true" });
  for (const invalid of [
    { limit: "101" },
    { limit: "0" },
    { unread: "1" },
    { after: "invalid" },
    { userId: "any" },
    { eventId: "any" },
  ])
    expect(page.safeParse(invalid).success).toBe(false);
});
