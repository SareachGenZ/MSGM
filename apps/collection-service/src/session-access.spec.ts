import { randomUUID as uuid } from "node:crypto";
import { parseServiceEnv } from "./config/env.js";
import { authorize } from "./session-access.js";

const scope = { eventId: uuid(), actorId: uuid(), correlationId: uuid() };
const env = parseServiceEnv({
  USER_SERVICE_ORIGIN: "http://localhost:4002",
  EVENT_SERVICE_ORIGIN: "http://localhost:4003",
  INTERNAL_SERVICE_TOKEN: uuid(),
  DATABASE_URL: "postgresql://localhost/test",
});
function permission(userId = scope.actorId, eventPermissions = ["collection.manage"]) {
  return Response.json({
    data: {
      userId,
      eventPermissions,
      authzVersion: 1,
      isActive: true,
      hasEventAccess: true,
      platformPermissions: [],
    },
  });
}
afterEach(() => {
  jest.restoreAllMocks();
});
it.each(["ARCHIVED", "CANCELLED", "DRAFT", "UPCOMING", "COMPLETED"])(
  "blocks reopening during %s",
  async (status) => {
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(permission())
      .mockResolvedValueOnce(Response.json({ data: { id: scope.eventId, status } }));
    await expect(authorize(env, scope, "collection.manage", "REOPEN")).rejects.toMatchObject({
      status: 409,
    });
  },
);
it("denies assignment when a manager lacks collection.assign", async () => {
  jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(permission());
  await expect(authorize(env, scope, "collection.assign", "ASSIGN", uuid())).rejects.toMatchObject({
    status: 403,
  });
});
it("checks the target's current submission permission", async () => {
  const target = uuid();
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(permission(scope.actorId, ["collection.assign"]))
    .mockResolvedValueOnce(permission(target, ["gifts.read"]));
  await expect(authorize(env, scope, "collection.assign", "ASSIGN", target)).rejects.toMatchObject({
    status: 403,
  });
});
it("rejects an active response for another event", async () => {
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(permission())
    .mockResolvedValueOnce(Response.json({ data: { id: uuid(), status: "ACTIVE" } }));
  await expect(authorize(env, scope, "collection.manage", "OPEN")).rejects.toMatchObject({
    status: 503,
  });
});
