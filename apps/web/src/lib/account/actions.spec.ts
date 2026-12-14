import { saveEvent } from "@/lib/events/actions";
import { headers } from "next/headers";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { changeStatus, recover, saveProfile, setPermissions } from "./actions";
jest.mock("next/headers", () => ({ headers: jest.fn() }));
jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));

const draft = {
  kind: "create",
  key: "20000000-0000-4000-8000-000000000002",
  values: {
    title: "Synthetic",
    coupleNames: ["One", "Two"],
    local: "2030-04-05T12:00",
    timezone: "Asia/Phnom_Penh",
    venue: "",
    location: "",
    description: "",
    contact: "",
  },
};
it("checks origin and creation permission before forwarding wedding data", async () => {
  principal([]);
  expect(await saveEvent(draft)).toHaveProperty("error");
  principal(["events.create"]);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: "https://other.test" }));
  expect(await saveEvent(draft)).toHaveProperty("error");
  expect(request).not.toHaveBeenCalled();
});
it("preserves the creation key and sends a UTC instant with an explicit zone", async () => {
  principal(["events.create"]);
  request.mockResolvedValue(Response.json({ data: { eventId: actor } }));
  expect(await saveEvent(draft)).toEqual({ id: actor });
  const init = request.mock.calls[0]?.[1];
  expect(new Headers(init?.headers).get("idempotency-key")).toBe(draft.key);
  expect(JSON.parse(String(init?.body))).toMatchObject({
    startsAt: "2030-04-05T05:00:00.000Z",
    timezone: "Asia/Phnom_Penh",
  });
});

const session = jest.mocked(getVerifiedBffSession);
const actor = "10000000-0000-4000-8000-000000000001";
const origin = "http://localhost:3000";
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const request = jest.fn<
  typeof fetch extends (...args: infer A) => infer R ? R : never,
  Parameters<typeof fetch>
>();
function principal(permissions: string[]) {
  session.mockResolvedValue({
    status: "authenticated",
    accessToken: "server-only-access",
    cachePartition: "synthetic-partition",
    bffSessionId: "synthetic",
    user: {
      id: actor,
      displayName: "Owner",
      emailNormalized: "owner@example.test",
      theme: "system",
    },
    platformPermissions: permissions,
  });
}
beforeEach(() => {
  jest.resetAllMocks();
  process.env.AUTH_URL = origin;
  process.env.API_GATEWAY_URL = "http://127.0.0.1:4000";
  jest.mocked(headers).mockResolvedValue(new Headers({ origin }));
  global.fetch = request;
  request.mockResolvedValue(Response.json({ data: {} }));
});
afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

it("returns generic recovery feedback and only forwards validated recovery fields", async () => {
  const f = new FormData();
  f.set("email", "user@example.test");
  f.set("accessToken", "unexpected");
  expect(await recover("forgot-password", f)).toEqual({
    ok: true,
    message: "If this account is eligible, a reset link will arrive by email.",
  });
  const call = request.mock.calls[0];
  expect(call).toBeDefined();
  const [url, init] = call ?? [];
  expect(url).toBe("http://127.0.0.1:4000/api/v1/auth/forgot-password");
  expect(JSON.parse(String(init?.body))).toEqual({ email: "user@example.test" });
  expect(new Headers(init?.headers).has("authorization")).toBe(false);
  expect(session).not.toHaveBeenCalled();
});
it("rejects foreign origins before session or gateway access", async () => {
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: "https://elsewhere.example" }));
  expect((await recover("forgot-password", new FormData())).ok).toBe(false);
  expect(request).not.toHaveBeenCalled();
});
it("checks current permissions before role writes and rejects malformed resource ids", async () => {
  principal(["roles.read"]);
  expect((await setPermissions(actor, new FormData())).ok).toBe(false);
  principal(["users.manage"]);
  expect((await changeStatus("../me", "activate", new FormData())).ok).toBe(false);
  expect(request).not.toHaveBeenCalled();
});
it("sends the recorded version and reports conflicts without replaying a write", async () => {
  principal([]);
  request.mockResolvedValue(
    Response.json({ error: { code: "VERSION_CONFLICT", message: "Conflict" } }, { status: 409 }),
  );
  const f = new FormData();
  f.set("version", "3");
  f.set("displayName", "New name");
  const response = await saveProfile(null, f);
  expect(response.ok).toBe(false);
  expect(response.message).toMatch(/Reload/);
  expect(request).toHaveBeenCalledTimes(1);
  const call = request.mock.calls[0];
  expect(call).toBeDefined();
  const [, init] = call ?? [];
  expect(JSON.parse(String(init?.body))).toEqual({
    displayName: "New name",
    phone: null,
    expectedVersion: 3,
  });
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer server-only-access");
});
