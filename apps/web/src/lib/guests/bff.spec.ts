import { GET } from "@/app/api/bff/guests/[eventId]/[resource]/route";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";

jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));
jest.mock("@/lib/account/gateway", () => ({ accountGateway: jest.fn() }));

const eventA = "10000000-0000-4000-8000-000000000001";
const eventB = "20000000-0000-4000-8000-000000000002";
const guestA = "30000000-0000-4000-8000-000000000003";

const request = jest.fn();
const session = jest.mocked(getVerifiedBffSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function callBff(eventId: string, resource: string, query = "", partition = "part-1") {
  const req = new Request(
    `http://localhost/api/bff/guests/${eventId}/${resource}${query ? `?${query}` : ""}`,
    { headers: { "x-wgms-partition": partition } },
  );
  return GET(req, { params: Promise.resolve({ eventId, resource }) });
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env.API_GATEWAY_URL = "http://127.0.0.1:4000";
  session.mockResolvedValue({
    status: "authenticated",
    user: {
      id: eventA,
      theme: "system",
      displayName: "Test",
      emailNormalized: "test@example.test",
    },
    platformPermissions: [],
    accessToken: "secret-access-token",
    cachePartition: "part-1",
    bffSessionId: "server-only",
  });
  jest
    .mocked(accountGateway)
    .mockReturnValue({ request } as unknown as ReturnType<typeof accountGateway>);
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

describe("Guest BFF route security and allowlist", () => {
  it("blocks bad event UUIDs, unallowlisted resources/query params, partition drift, and anonymous reads", async () => {
    expect((await callBff("not-uuid", "list")).status).toBe(404);
    expect((await callBff(eventA, "unknown-resource")).status).toBe(404);
    expect((await callBff(eventA, "list", "unexpected=1")).status).toBe(400);
    expect((await callBff(eventA, "list", "", "stale-partition")).status).toBe(409);

    session.mockResolvedValue({ status: "unauthenticated" });
    expect((await callBff(eventA, "list")).status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });

  it("derives event guest permissions accurately including BR-12 export gate", async () => {
    request
      .mockResolvedValueOnce({ data: { id: eventA, title: "Alpha", status: "ACTIVE" } })
      .mockResolvedValueOnce({
        data: { eventPermissions: ["guests.read", "reports.export"], hasEventAccess: true },
      });

    const okRes = await callBff(eventA, "permissions");
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      data: {
        eventId: eventA,
        title: "Alpha",
        status: "ACTIVE",
        locked: false,
        permissions: {
          canRead: true,
          canWrite: false,
          canArchive: false,
          canImport: false,
          canManageGroups: false,
          canExport: true,
        },
      },
    });

    // BR-12: reports.export without guests.read must set canExport false
    request
      .mockResolvedValueOnce({ data: { id: eventA, title: "Alpha", status: "ARCHIVED" } })
      .mockResolvedValueOnce({
        data: { eventPermissions: ["reports.export"], hasEventAccess: true },
      });

    const blockedRes = await callBff(eventA, "permissions");
    expect(blockedRes.status).toBe(200);
    expect((await blockedRes.json()).data).toMatchObject({
      locked: true,
      permissions: { canRead: false, canExport: false },
    });
  });

  it("conceals cross-event records if upstream returns mismatched eventId", async () => {
    request.mockResolvedValue({
      data: [{ id: guestA, eventId: eventB, name: "Leaked cross-event guest" }],
      meta: { nextCursor: null },
    });

    const listRes = await callBff(eventA, "list", "q=Leaked");
    expect(listRes.status).toBe(404);
    expect(await listRes.text()).not.toContain("Leaked cross-event guest");
  });

  it("forwards filtered guest CSV export preserving UTF-8 BOM and download headers", async () => {
    const csvPayload = "\uFEFFid,name\r\n1,'=CMD|calc\r\n";
    global.fetch = jest.fn(async () => {
      return new Response(Buffer.from(csvPayload, "utf8"), {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="guests-${eventA.slice(0, 8)}.csv"`,
        },
      });
    });

    const res = await callBff(eventA, "export", "q=cmd&sort=name_asc&format=csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="guests-${eventA.slice(0, 8)}.csv"`,
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.toString("utf8")).toBe(csvPayload);
  });
});
