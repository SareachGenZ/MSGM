import { parseServiceEnv } from "./config/env.js";
import { nextRetry, sendResend } from "./delivery.js";

it("requires a matching verified domain to enable delivery", () => {
  expect(parseServiceEnv({}).NOTIFICATION_EMAIL_ENABLED).toBe("false");
  const env = {
    NOTIFICATION_EMAIL_ENABLED: "true",
    RESEND_API_KEY: "re_fixture",
    EMAIL_FROM: "sender@example.test",
    DATABASE_URL: "postgresql://localhost/test",
    USER_SERVICE_ORIGIN: "http://localhost",
    INTERNAL_SERVICE_TOKEN: "x".repeat(32),
  };
  expect(() => parseServiceEnv(env)).toThrow(/verified/);
  expect(() => parseServiceEnv({ ...env, RESEND_VERIFIED_DOMAIN: "wrong.test" })).toThrow(
    /verified/,
  );
  expect(
    parseServiceEnv({ ...env, RESEND_VERIFIED_DOMAIN: "example.test" }).NOTIFICATION_EMAIL_ENABLED,
  ).toBe("true");
});

it("bounds retries and honors a longer provider delay", () => {
  expect(nextRetry(1, new Date(0), 90000)?.getTime()).toBe(90000);
  expect(nextRetry(5, new Date(0))?.getTime()).toBe(14400000);
  expect(nextRetry(6, new Date(0))).toBeNull();
});

it.each([
  [403, false],
  [409, false],
  [429, true],
  [503, true],
] as const)("classifies HTTP %i", async (status, retry) => {
  expect(
    await sendResend("fixture", "one", "{}", async () => new Response(null, { status })),
  ).toMatchObject({ retry });
});
it("retries concurrent provider requests", async () => {
  expect(
    await sendResend("fixture", "one", "{}", async () =>
      Response.json({ name: "concurrent_idempotent_requests" }, { status: 409 }),
    ),
  ).toMatchObject({ retry: true });
});
