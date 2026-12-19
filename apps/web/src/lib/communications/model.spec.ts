import { randomUUID as uuid } from "node:crypto";
import { accessFor, routeFor } from "./model";

const event = uuid(),
  id = uuid(),
  guestId = uuid();
it("requires event membership for all invitation controls", () => {
  expect(
    accessFor({
      hasEventAccess: false,
      eventPermissions: ["invitations.manage", "rsvp.read", "rsvp.write", "guests.read"],
    }),
  ).toEqual({ manage: false, read: false, write: false, guests: false });
  expect(accessFor({ hasEventAccess: true, eventPermissions: ["invitations.manage"] })).toEqual({
    manage: true,
    read: false,
    write: false,
    guests: false,
  });
});
it("rejects arbitrary actions, ids, recipient filters and public RSVP paths", () => {
  for (const parts of [
    [event, id, "sent"],
    [event, id, "send", "extra"],
    ["public", id, "rsvp"],
    [event, "../other", "send"],
    ["notifications", id, "read-all"],
  ])
    expect(routeFor("POST", parts)).toBeUndefined();
  expect(routeFor("GET", ["notifications"])?.query?.safeParse({ userId: uuid() }).success).toBe(
    false,
  );
  expect(routeFor("POST", [event])?.input?.safeParse({ guestId, status: "SENT" }).success).toBe(
    false,
  );
});
it("validates independent RSVP versions and counts", () => {
  const body = routeFor("PUT", [event, id, "rsvp"])?.input;
  const data = { response: "NOT_ATTENDING", expectedVersion: 0, companionCount: 0, notes: null };
  expect(body?.safeParse(data).success).toBe(true);
  for (const change of [
    { companionCount: 1 },
    { response: "MAYBE", companionCount: 51 },
    { expectedVersion: -1 },
    { notes: "a".repeat(1001) },
  ])
    expect(body?.safeParse({ ...data, ...change }).success).toBe(false);
});
it("strips private fields and fails closed on a mismatched invitation or wedding", () => {
  const row = {
    id,
    eventId: event,
    guestId,
    version: 1,
    createdAt: new Date().toISOString(),
    expiresAt: null,
    revokedAt: null,
    deliverySummaryStatus: "DRAFT",
    reference: "hidden",
  };
  const list = routeFor("GET", [event])?.output;
  expect(list?.parse([row])).toEqual([expect.not.objectContaining({ reference: "hidden" })]);
  expect(list?.safeParse([{ ...row, eventId: uuid() }]).success).toBe(false);
  expect(
    routeFor("POST", [event, id, "send"])?.output.safeParse({ id: uuid(), version: 2 }).success,
  ).toBe(false);
});
