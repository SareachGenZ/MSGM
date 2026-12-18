import { randomUUID } from "node:crypto";
import { GET, POST } from "@/app/api/bff/corrections/[eventId]/[...parts]/route";
import { accountGateway } from "@/lib/account/gateway";

jest.mock("@/lib/auth/bff-session", () => ({
  getVerifiedBffSession: async () => ({
    status: "authenticated",
    cachePartition: "active",
    accessToken: "server-only",
  }),
}));
jest.mock("@/lib/account/gateway", () => ({ accountGateway: jest.fn() }));
jest.mock("@/lib/env", () => ({
  parseWebServerEnv: () => ({ AUTH_URL: "http://localhost:3000" }),
}));

const eventId = randomUUID(),
  giftId = randomUUID(),
  correctionId = randomUUID();
const request = jest.fn();
const origin = "http://localhost:3000";
const headers = {
  "x-wgms-partition": "active",
  "idempotency-key": randomUUID(),
  origin,
  "content-type": "application/json",
};
const url = origin + "/api/bff/corrections/" + eventId + "/" + giftId;
const context = (parts: string[]) => ({ params: Promise.resolve({ eventId, parts }) });
beforeEach(() => {
  jest.resetAllMocks();
  jest
    .mocked(accountGateway)
    .mockReturnValue({ request } as unknown as ReturnType<typeof accountGateway>);
});

it("blocks ambiguous cursors and unexpected decision paths before forwarding", async () => {
  expect(
    (
      await GET(
        new Request(url + "?cursor=" + giftId + "&cursor=" + eventId, { headers }),
        context([giftId]),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await POST(
        new Request(url, { headers, method: "POST" }),
        context([giftId, correctionId, "approve"]),
      )
    ).status,
  ).toBe(404);
  expect(request).not.toHaveBeenCalled();
});

it("never returns a private page for a different event or gift", async () => {
  const data = {
    eventId,
    giftId,
    guestId: randomUUID(),
    collectorId: randomUUID(),
    collectedAt: new Date().toISOString(),
    reference: "fixture",
    type: "CASH",
    status: "VERIFIED",
    version: 2,
    effectiveRevisionId: randomUUID(),
    revisions: [],
  };
  const meta = {
    canRequest: true,
    canReview: false,
    allowedCurrencies: ["USD"],
    categories: [],
    nextCursor: null,
  };
  for (const other of [{ eventId: randomUUID() }, { giftId: randomUUID() }]) {
    request.mockResolvedValueOnce({ data: { ...data, ...other }, meta });
    const response = await GET(new Request(url, { headers }), context([giftId]));
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("fixture");
  }
});

it("checks the committed scope, version and outcome before reporting a decision", async () => {
  const receipt = {
    eventId,
    giftId,
    correctionId,
    version: 4,
    status: "APPROVED",
    decisionId: randomUUID(),
    decidedAt: new Date().toISOString(),
  };
  const decide = () =>
    POST(
      new Request(url + "/" + correctionId + "/decision", {
        headers,
        method: "POST",
        body: JSON.stringify({ decision: "APPROVE", expectedVersion: 3 }),
      }),
      context([giftId, correctionId, "decision"]),
    );
  for (const other of [
    { version: 3 },
    { status: "REJECTED" },
    { correctionId: randomUUID() },
    { giftId: randomUUID() },
  ]) {
    request.mockResolvedValueOnce({ data: { ...receipt, ...other } });
    expect((await decide()).status).toBe(503);
  }
  request.mockResolvedValueOnce({ data: { ...receipt, privateField: "unexpected" } });
  expect(await (await decide()).json()).toEqual({ data: receipt });
});
