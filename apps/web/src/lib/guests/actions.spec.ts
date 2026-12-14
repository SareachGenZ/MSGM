import { headers } from "next/headers";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import {
  archiveGuestAction,
  previewGuestImportAction,
  saveGuestAction,
  submitGuestImportAction,
} from "./actions";

jest.mock("next/headers", () => ({ headers: jest.fn() }));
jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));

const session = jest.mocked(getVerifiedBffSession);
const eventId = "10000000-0000-4000-8000-000000000001";
const guestId = "20000000-0000-4000-8000-000000000002";
const idemKey = "30000000-0000-4000-8000-000000000003";
const origin = "http://localhost:3000";
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const request = jest.fn<
  typeof fetch extends (...args: infer A) => infer R ? R : never,
  Parameters<typeof fetch>
>();

beforeEach(() => {
  jest.resetAllMocks();
  process.env.AUTH_URL = origin;
  process.env.API_GATEWAY_URL = "http://127.0.0.1:4000";
  jest.mocked(headers).mockResolvedValue(new Headers({ origin }));
  session.mockResolvedValue({
    status: "authenticated",
    accessToken: "server-only-token",
    cachePartition: "part-1",
    bffSessionId: "bff-1",
    user: {
      id: "40000000-0000-4000-8000-000000000004",
      displayName: "Owner",
      emailNormalized: "owner@example.test",
      theme: "system",
    },
    platformPermissions: [],
  });
  global.fetch = request;
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

describe("Guest server actions", () => {
  it("enforces same-origin CSRF checks and authentication", async () => {
    jest.mocked(headers).mockResolvedValue(new Headers({ origin: "https://evil.test" }));
    expect(await archiveGuestAction({ eventId, guestId, expectedVersion: 1 })).toEqual({
      error: "Reload the page to verify this form.",
    });

    jest.mocked(headers).mockResolvedValue(new Headers({ origin }));
    session.mockResolvedValue({ status: "unauthenticated" });
    expect(await archiveGuestAction({ eventId, guestId, expectedVersion: 1 })).toEqual({
      error: "Sign in again to continue.",
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("saves guest records and forwards advisory duplicate hints cleanly", async () => {
    request.mockResolvedValue(
      Response.json({
        data: { id: guestId, eventId, name: "Sokha", version: 1 },
        meta: {
          duplicateHints: [
            { id: "peer", name: "Sokha", phone: null, email: null, matchReasons: ["NAME"] },
          ],
        },
      }),
    );

    const res = await saveGuestAction({
      mode: "create",
      eventId,
      values: {
        name: "Sokha",
        phone: "",
        email: "",
        address: "",
        relationship: "",
        categoryId: "",
        companionCount: 0,
        expectedAttendanceStatus: "PENDING",
        actualAttendanceStatus: "UNKNOWN",
        actualAttendanceCount: "",
        notes: "",
      },
    });
    expect("guest" in res).toBe(true);
    if ("guest" in res) {
      expect(res.guest.id).toBe(guestId);
      expect(res.duplicateHints).toHaveLength(1);
    }
  });

  it("forwards CSV preview and preserves Idempotency-Key on guest import submission", async () => {
    request.mockResolvedValueOnce(
      Response.json({
        data: {
          fileId: null,
          originalFileName: "list.csv",
          defaultPolicy: "PARTIAL_SUCCESS",
          headers: ["name"],
          rowCounts: { total: 1, valid: 1, invalid: 0 },
          duplicateHintCount: 0,
          rows: [],
          rowsTruncated: false,
        },
      }),
    );
    const previewRes = await previewGuestImportAction({
      eventId,
      csvContent: "name\nSokha",
      originalFileName: "list.csv",
    });
    expect("preview" in previewRes).toBe(true);

    request.mockResolvedValueOnce(
      Response.json({
        data: {
          id: "50000000-0000-4000-8000-000000000005",
          eventId,
          policy: "PARTIAL_SUCCESS",
          status: "COMPLETED",
          rowCounts: { total: 1, imported: 1, invalid: 0, skipped: 0 },
        },
      }),
    );
    const importRes = await submitGuestImportAction({
      eventId,
      idempotencyKey: idemKey,
      policy: "PARTIAL_SUCCESS",
      csvContent: "name\nSokha",
      originalFileName: "list.csv",
    });
    expect("job" in importRes).toBe(true);
    const init = request.mock.calls[1]?.[1];
    expect(new Headers(init?.headers).get("idempotency-key")).toBe(idemKey);
  });
});
