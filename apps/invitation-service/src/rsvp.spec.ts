import { attendance, responseSchema } from "./rsvp.js";

const base = { response: "ATTENDING", expectedVersion: 0, companionCount: 0 };
it.each([-1, 0.5, 51, "1", null])("rejects invalid companions %p", (companionCount) => {
  expect(responseSchema.safeParse({ ...base, companionCount }).success).toBe(false);
});
it("keeps pending distinct from a submitted response", () => {
  expect(attendance(null)).toEqual({
    response: "PENDING",
    label: "Pending",
    version: 0,
    companionCount: 0,
    attendeeCount: 0,
  });
  expect(responseSchema.safeParse({ ...base, response: "PENDING" }).success).toBe(false);
});
it("counts the invited guest only on confirmation", () => {
  expect(attendance({ response: "ATTENDING", version: 1, companionCount: 50 }).attendeeCount).toBe(
    51,
  );
  expect(attendance({ response: "MAYBE", version: 2, companionCount: 2 }).attendeeCount).toBe(0);
  expect(
    responseSchema.safeParse({ ...base, response: "NOT_ATTENDING", companionCount: 1 }).success,
  ).toBe(false);
});
it("normalizes optional notes and rejects invalid writes", () => {
  expect(responseSchema.parse({ ...base, notes: "  " }).notes).toBeNull();
  for (const patch of [
    { notes: "x".repeat(1001) },
    { notes: "a\0b" },
    { expectedVersion: -1 },
    { actorType: "GUEST" },
    { attendanceCount: 0 },
  ]) {
    expect(responseSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  }
});
