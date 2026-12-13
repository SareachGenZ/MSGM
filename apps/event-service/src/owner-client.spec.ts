import { randomUUID } from "node:crypto";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { UserOwnerClient } from "./owner-client.js";

describe("WG-S3-02 User owner contract", () => {
  const client = new UserOwnerClient("http://127.0.0.1:4002", randomUUID());
  const userId = randomUUID();
  const eventId = randomUUID();
  const correlationId = randomUUID();
  const assignment = {
    id: randomUUID(),
    userId,
    eventId,
    roleName: "OWNER",
    status: "ACTIVE",
    revokedAt: null,
  };
  afterEach(() => jest.restoreAllMocks());

  it.each([
    { eventId: randomUUID() },
    { userId: randomUUID() },
    { status: "REVOKED" },
    { revokedAt: new Date().toISOString() },
    { roleName: "EVENT_ADMIN" },
    { id: "invalid" },
  ])("rejects an unsafe assignment %j", async (change) => {
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ data: { ...assignment, ...change }, correlationId }));
    await expect(client.assign(eventId, userId, correlationId)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it("denies an unrelated permissions response", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        correlationId,
        data: { userId: randomUUID(), isActive: true, platformPermissions: ["events.create"] },
      }),
    );
    await expect(client.authorize(userId, correlationId)).rejects.toThrow(ForbiddenException);
  });
  it("fails closed on mismatched correlation or an unavailable service", async () => {
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: assignment, correlationId: randomUUID() }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new Error("internal network error"));
    for (let i = 0; i < 3; i++) {
      await expect(client.assign(eventId, userId, correlationId)).rejects.toThrow(
        "Owner verification unavailable",
      );
    }
  });
});
