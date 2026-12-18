import { WgmsApiClient, WgmsApiError } from "./index.js";

describe("@wgms/api-client", () => {
  it("forwards correlation ID, idempotency key, and server bearer token on gift submission", async () => {
    let capturedHeaders: Headers | undefined;
    let capturedUrl = "";

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({
          data: {
            id: "gift-1",
            reference: "G-000001",
            status: "PENDING",
            version: 1,
          },
          correlationId: "corr-123",
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      );
    };

    const client = new WgmsApiClient({
      baseUrl: "http://127.0.0.1:4000",
      fetchImpl: mockFetch,
      getAccessToken: () => "server-only-jwt",
    });

    const result = await client.submitGift(
      "event-1",
      {
        guestId: "11111111-1111-4111-8111-111111111111",
        sessionId: "22222222-2222-4222-8222-222222222222",
        type: "CASH",
        amount: "100.00",
        currency: "USD",
        collectedAt: "2026-12-10T04:30:00Z",
      },
      "33333333-3333-4333-8333-333333333333",
      { correlationId: "corr-123" },
    );

    expect(capturedUrl).toBe("http://127.0.0.1:4000/api/v1/events/event-1/gifts");
    expect(capturedHeaders?.get("x-correlation-id")).toBe("corr-123");
    expect(capturedHeaders?.get("idempotency-key")).toBe("33333333-3333-4333-8333-333333333333");
    expect(capturedHeaders?.get("authorization")).toBe("Bearer server-only-jwt");
    expect(result.data.reference).toBe("G-000001");
  });

  it("parses structured VERSION_CONFLICT errors", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "VERSION_CONFLICT",
            message: "Record has changed. Reload and review.",
            fieldErrors: [],
          },
          correlationId: "corr-409",
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      );

    const client = new WgmsApiClient({
      baseUrl: "http://127.0.0.1:4000",
      fetchImpl: mockFetch,
    });

    try {
      await client.decideGift(
        "event-1",
        "gift-1",
        { expectedVersion: 1, decision: "VERIFY", reason: null },
        "44444444-4444-4444-8444-444444444444",
      );
      throw new Error("Expected WgmsApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(WgmsApiError);
      const apiError = error as WgmsApiError;
      expect(apiError.status).toBe(409);
      expect(apiError.code).toBe("VERSION_CONFLICT");
      expect(apiError.correlationId).toBe("corr-409");
    }
  });

  it("returns GiftDecisionReceipt on 200 decision commit", async () => {
    const receipt = {
      eventId: "event-1",
      giftId: "gift-1",
      commandId: "55555555-5555-4555-8555-555555555555",
      version: 2,
      status: "VERIFIED",
      decidedAt: "2026-12-15T04:00:00Z",
    };
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ data: receipt, correlationId: "corr-200" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    const client = new WgmsApiClient({
      baseUrl: "http://127.0.0.1:4000",
      fetchImpl: mockFetch,
    });

    const result = await client.decideGift(
      "event-1",
      "gift-1",
      { expectedVersion: 1, decision: "VERIFY", reason: null },
      "44444444-4444-4444-8444-444444444444",
    );

    expect(result.data).toEqual(receipt);
  });
});
