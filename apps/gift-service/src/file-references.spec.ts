import { randomUUID } from "node:crypto";
import { parseServiceEnv } from "./config/env.js";
import { fileReferences } from "./file-references.js";

const scope = {
  eventId: randomUUID(),
  actorId: randomUUID(),
  idempotencyKey: randomUUID(),
  correlationId: randomUUID(),
};
const file = {
  eventId: scope.eventId,
  actorId: scope.actorId,
  submissionKey: scope.idempotencyKey,
  fileId: randomUUID(),
  ownerType: "GIFT",
  status: "READY",
  mimeType: "application/pdf",
  sizeBytes: 1024,
  expiresAt: "2099-01-01T00:00:00Z",
};
const check = fileReferences(
  parseServiceEnv({
    FILE_SERVICE_ORIGIN: "http://localhost:4020",
    INTERNAL_SERVICE_TOKEN: randomUUID(),
  }),
);
afterEach(() => {
  jest.restoreAllMocks();
});
it.each([
  { actorId: randomUUID() },
  { submissionKey: randomUUID() },
  { fileId: randomUUID() },
  { ownerType: "GUEST" },
  { status: "SCANNING" },
  { expiresAt: "2000-01-01T00:00:00Z" },
  { sizeBytes: 0 },
  { sizeBytes: 10485761 },
  { mimeType: "text/html" },
  { storagePath: "private" },
])("rejects unsafe metadata %j", async (override) => {
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ data: [{ ...file, ...override }] }));
  await expect(check(scope, [file.fileId])).rejects.toMatchObject({ status: 422 });
});
it("fails closed when verification is disabled or unreachable", async () => {
  const request = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
  await expect(fileReferences(parseServiceEnv({}))(scope, [file.fileId])).rejects.toMatchObject({
    status: 503,
  });
  expect(request).not.toHaveBeenCalled();
  await expect(check(scope, [file.fileId])).rejects.toMatchObject({ status: 503 });
});
