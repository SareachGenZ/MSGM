import { GET, POST } from "@/app/api/bff/verification/[eventId]/[...parts]/route";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";

jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));
jest.mock("@/lib/account/gateway", () => ({ accountGateway: jest.fn() }));

const eventId = "10000000-0000-4000-8000-000000000001";
const giftId = "20000000-0000-4000-8000-000000000002";
const guestId = "30000000-0000-4000-8000-000000000003";
const sessionId = "40000000-0000-4000-8000-000000000004";
const commandId = "50000000-0000-4000-8000-000000000005";
const idemKey = "60000000-0000-4000-8000-000000000006";

const request = jest.fn();
const decideGift = jest.fn();
const session = jest.mocked(getVerifiedBffSession);
const originalAuthUrl = process.env.AUTH_URL;
const originalAuthSecret = process.env.AUTH_SECRET;
const originalGatewayUrl = process.env.API_GATEWAY_URL;

function getQueue(query = "", partition = "current") {
  const req = new Request(
    "http://localhost:3000/api/bff/verification/" + eventId + "/queue" + query,
    {
      headers: { "x-wgms-partition": partition },
    },
  );
  return GET(req, { params: Promise.resolve({ eventId, parts: ["queue"] }) });
}

function postDecision(
  body: unknown,
  options: {
    partition?: string;
    origin?: string;
    key?: string | null;
    parts?: string[];
  } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-wgms-partition": options.partition ?? "current",
    origin: options.origin ?? "http://localhost:3000",
  };
  if (options.key !== null) {
    headers["idempotency-key"] = options.key ?? idemKey;
  }
  const req = new Request(
    "http://localhost:3000/api/bff/verification/" + eventId + "/gifts/" + giftId + "/decisions",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
  return POST(req, {
    params: Promise.resolve({
      eventId,
      parts: options.parts ?? ["gifts", giftId, "decisions"],
    }),
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env.AUTH_URL = "http://localhost:3000";
  process.env.AUTH_SECRET = "test-secret-that-is-over-32-characters-long";
  process.env.API_GATEWAY_URL = "http://localhost:4000";
  session.mockResolvedValue({
    status: "authenticated",
    user: {
      id: "70000000-0000-4000-8000-000000000007",
      theme: "system",
      displayName: "Reviewer",
      emailNormalized: "reviewer@example.test",
    },
    platformPermissions: [],
    accessToken: "server-only-token",
    cachePartition: "current",
    bffSessionId: "bff-only",
  });
  jest
    .mocked(accountGateway)
    .mockReturnValue({ request, decideGift } as unknown as ReturnType<typeof accountGateway>);
});

afterAll(() => {
  process.env.AUTH_URL = originalAuthUrl;
  process.env.AUTH_SECRET = originalAuthSecret;
  process.env.API_GATEWAY_URL = originalGatewayUrl;
});

it("enforces route allowlist, query validation, partition and session checks on queue reads", async () => {
  expect(
    (
      await GET(new Request("http://localhost:3000/api/bff/verification/bad/queue"), {
        params: Promise.resolve({ eventId: "bad", parts: ["queue"] }),
      })
    ).status,
  ).toBe(404);
  expect((await getQueue("?cursor=not-a-uuid")).status).toBe(400);
  expect((await getQueue("?unexpected=1")).status).toBe(400);
  expect((await getQueue("", "stale")).status).toBe(409);

  session.mockResolvedValue({ status: "unauthenticated" });
  expect((await getQueue()).status).toBe(401);
  expect(request).not.toHaveBeenCalled();
});

it("rejects cross-event queue rows and returns validated pending rows", async () => {
  const row = {
    id: giftId,
    eventId,
    guestId,
    sessionId,
    categoryId: null,
    reference: "G-000010",
    status: "PENDING",
    version: 1,
    type: "CASH",
    categoryName: null,
    description: null,
    amount: "25.00",
    currency: "USD",
    estimateAmount: null,
    estimateCurrency: null,
    collectedAt: "2026-12-15T01:00:00Z",
    createdAt: "2026-12-15T01:00:00Z",
  };
  request.mockResolvedValueOnce({
    data: [{ ...row, eventId: "99999999-9999-4999-8999-999999999999" }],
    meta: { hasMore: false, nextCursor: null, canSubmit: false },
  });
  expect((await getQueue()).status).toBe(404);

  request.mockResolvedValueOnce({
    data: [row],
    meta: { hasMore: false, nextCursor: null, canSubmit: false },
  });
  const ok = await getQueue("?q=G-000010");
  expect(ok.status).toBe(200);
  expect(ok.headers.get("cache-control")).toContain("no-store");
  expect(await ok.json()).toEqual({
    data: [row],
    meta: { hasMore: false, nextCursor: null, canSubmit: false },
  });
});

it("enforces origin, partition, idempotency key, schema and receipt verification on decisions", async () => {
  expect(
    (
      await postDecision(
        { expectedVersion: 1, decision: "VERIFY", reason: null },
        { origin: "https://evil.example" },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await postDecision(
        { expectedVersion: 1, decision: "VERIFY", reason: null },
        { partition: "stale" },
      )
    ).status,
  ).toBe(403);
  expect(
    (await postDecision({ expectedVersion: 1, decision: "VERIFY", reason: null }, { key: null }))
      .status,
  ).toBe(400);
  expect(
    (await postDecision({ expectedVersion: 1, decision: "REJECT", reason: "  " })).status,
  ).toBe(422);
  expect(decideGift).not.toHaveBeenCalled();

  decideGift.mockResolvedValueOnce({
    data: {
      eventId,
      giftId,
      commandId,
      version: 1,
      status: "VERIFIED",
      decidedAt: "2026-12-15T02:00:00Z",
    },
  });
  expect(
    (await postDecision({ expectedVersion: 1, decision: "VERIFY", reason: null })).status,
  ).toBe(503);

  const validReceipt = {
    eventId,
    giftId,
    commandId,
    version: 2,
    status: "VERIFIED",
    decidedAt: "2026-12-15T02:00:00Z",
  };
  decideGift.mockResolvedValueOnce({ data: validReceipt });
  const ok = await postDecision({ expectedVersion: 1, decision: "VERIFY", reason: null });
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ data: validReceipt });
});
