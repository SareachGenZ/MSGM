import { randomUUID } from "node:crypto";
import type { FileObject } from "../generated/prisma/index.js";
import { parseServiceEnv } from "./config/env.js";
import { issue, verify } from "./lifecycle.js";

const now = Date.parse("2026-12-19T01:00:00Z"),
  secret = randomUUID(),
  actor = randomUUID();
const file = {
  id: randomUUID(),
  eventId: randomUUID(),
  generation: "111",
  expiresAt: null,
} as FileObject;
const params = (url: string) =>
  Object.fromEntries(new URL(url, "https://fixture.test").searchParams);
it("expires at one minute and binds identity, scope, resource and generation", () => {
  const receipt = issue(secret, actor, file, null, now);
  const query = params(receipt.downloadUrl);
  expect(Number(query.expires)).toBe(now + 60000);
  expect(() => verify(secret, actor, file, query, now + 59999)).not.toThrow();
  expect(() => verify(secret, actor, file, query, now + 60000)).toThrow();
  expect(() => verify(secret, randomUUID(), file, query, now)).toThrow();
  expect(() => verify(randomUUID(), actor, file, query, now)).toThrow();
  for (const patch of [{ eventId: randomUUID() }, { id: randomUUID() }, { generation: "222" }])
    expect(() => verify(secret, actor, { ...file, ...patch }, query, now)).toThrow();
  for (const patch of [
    { expires: String(now + 59999) },
    { signature: "0".repeat(64) },
    { signature: "invalid" },
    { extra: "1" },
  ])
    expect(() => verify(secret, actor, file, { ...query, ...patch }, now)).toThrow();
});
it("caps links at both the file and report deadlines", () => {
  const short = { ...file, expiresAt: new Date(now + 10000) };
  for (const offset of [5000, 20000]) {
    const link = issue(secret, actor, short, new Date(now + offset), now);
    expect(Date.parse(link.expiresAt)).toBe(now + Math.min(offset, 10000));
  }
  expect(() => issue(secret, actor, short, new Date(now), now)).toThrow();
});
it("keeps cleanup opt-in and separates signing credentials", () => {
  expect(parseServiceEnv({}).FILE_CLEANUP_ENABLED).toBe("false");
  expect(() => parseServiceEnv({ FILE_CLEANUP_ENABLED: "true" })).toThrow();
  expect(() => parseServiceEnv({ FILE_DOWNLOAD_SECRET: "short" })).toThrow();
  expect(() =>
    parseServiceEnv({ FILE_DOWNLOAD_SECRET: secret, INTERNAL_SERVICE_TOKEN: secret }),
  ).toThrow();
});
