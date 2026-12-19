import { randomUUID } from "node:crypto";
import { parseServiceEnv } from "./config/env.js";
import { matchesType } from "./storage.js";
import { giftSchema, requestSchema } from "./uploads.js";

const base = {
  ownerType: "GIFT",
  ownerId: randomUUID(),
  mimeType: "image/jpeg",
  sizeBytes: 10 * 1024 * 1024,
  checksum: "A".repeat(64),
};
it("bounds the declared size and accepts only the approved content types", () => {
  for (const mimeType of ["image/jpeg", "image/png", "image/webp", "application/pdf"]) {
    expect(requestSchema.parse({ ...base, mimeType }).checksum).toBe("a".repeat(64));
  }
  for (const extra of [
    { sizeBytes: 0 },
    { sizeBytes: base.sizeBytes + 1 },
    { sizeBytes: 1.5 },
    { mimeType: "image/svg+xml" },
    { checksum: "bad" },
    { ownerType: "USER" },
    { objectKey: "uploads/other" },
    { filename: "private.pdf" },
  ]) {
    expect(requestSchema.safeParse({ ...base, ...extra }).success).toBe(false);
  }
});
it("rejects duplicate references and verifies submission identity", () => {
  const fileId = randomUUID(),
    input = { actorId: randomUUID(), submissionKey: randomUUID(), fileIds: [fileId] };
  expect(giftSchema.safeParse(input).success).toBe(true);
  for (const fileIds of [[], [fileId, fileId], Array.from({ length: 11 }, () => randomUUID())])
    expect(giftSchema.safeParse({ ...input, fileIds }).success).toBe(false);
});
it.each([
  ["image/jpeg", Buffer.from("ffd8ffe00010ffd9", "hex")],
  ["image/png", Buffer.from("89504e470d0a1a0a0000000d494844520000000049454e44ae426082", "hex")],
  ["image/webp", Buffer.from("524946460c000000574542505650382000000000", "hex")],
  ["application/pdf", Buffer.from("%PDF-1.7\n%%EOF\n")],
] as const)("checks %s container markers independently of metadata", (mime, bytes) => {
  expect(matchesType(bytes, mime)).toBe(true);
  expect(matchesType(Buffer.from("<html>fixture</html>"), mime)).toBe(false);
  expect(matchesType(bytes.subarray(0, 5), mime)).toBe(false);
});
it("fails closed for partial storage configuration", () => {
  expect(() => parseServiceEnv({ GCS_TOKEN_FILE: "fixture" })).toThrow(/Incomplete/);
  expect(() => parseServiceEnv({ GCS_BUCKET: "../other" })).toThrow(/Invalid/);
  expect(() => parseServiceEnv({ GCS_SIGNER_EMAIL: "other@example.test" })).toThrow(/Invalid/);
});
