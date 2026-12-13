import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { EventStatus } from "../generated/prisma/index.js";
import { checkAccess, checkTransition } from "./lifecycle.js";

describe("WG-S3-01 lifecycle", () => {
  const valid = new Set([
    "DRAFT-UPCOMING",
    "UPCOMING-ACTIVE",
    "ACTIVE-COMPLETED",
    "COMPLETED-ARCHIVED",
    "ARCHIVED-COMPLETED",
    "DRAFT-CANCELLED",
    "UPCOMING-CANCELLED",
    "ACTIVE-CANCELLED",
  ]);
  for (const from of Object.values(EventStatus)) {
    it.each(Object.values(EventStatus))(`${from} to %s`, (to) => {
      const apply = () => checkTransition(from, to, "schedule changed");
      if (valid.has(`${from}-${to}`)) expect(apply).not.toThrow();
      else expect(apply).toThrow(ConflictException);
    });
  }
  it("requires substantive reasons for exceptional transitions", () => {
    expect(() => checkTransition("ARCHIVED", "COMPLETED")).toThrow(BadRequestException);
    expect(() => checkTransition("ACTIVE", "CANCELLED", "   ")).toThrow(BadRequestException);
  });
  const owner = {
    active: true,
    eventId: "A",
    role: "OWNER",
    actorId: "actor",
    permissions: ["events.transition"],
  };
  it.each([
    { active: false },
    { eventId: "B" },
    { role: "VIEWER" },
    { role: "PLATFORM_ADMIN" },
    { role: "EVENT_ADMIN", permissions: ["events.read"] },
  ])("denies %j", (change) => {
    expect(() => checkAccess({ ...owner, ...change }, "A")).toThrow(ForbiddenException);
  });
  it("requires a grant even for delegated admins", () => {
    expect(() => checkAccess({ ...owner, role: "EVENT_ADMIN" }, "A")).not.toThrow();
  });
});
