import {
  API_PREFIX,
  CORRELATION_ID_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  type ApiErrorCode,
  type ApiErrorEnvelope,
  type ApiSuccessEnvelope,
  type CreateGiftRequest,
  type CursorPageMeta,
  type FieldError,
  type GiftDecisionReceipt,
  type GiftDecisionRequest,
  type GiftSummaryDto,
  type HealthResponse,
  type ReportSummaryDto,
} from "@wgms/contracts";

export class WgmsApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | "NETWORK_ERROR" | "UNKNOWN_ERROR";
  readonly fieldErrors: readonly FieldError[];
  readonly correlationId: string | null;

  constructor(params: {
    status: number;
    code: ApiErrorCode | "NETWORK_ERROR" | "UNKNOWN_ERROR";
    message: string;
    fieldErrors?: readonly FieldError[];
    correlationId?: string | null;
  }) {
    super(params.message);
    this.name = "WgmsApiError";
    this.status = params.status;
    this.code = params.code;
    this.fieldErrors = params.fieldErrors ?? [];
    this.correlationId = params.correlationId ?? null;
  }
}

export interface WgmsApiClientOptions {
  readonly baseUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly getAccessToken?: () => Promise<string | undefined> | string | undefined;
}

export interface RequestCallOptions {
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as ApiErrorEnvelope).error === "object" &&
    (value as ApiErrorEnvelope).error !== null
  );
}

/**
 * Typed HTTP client for WGMS BFF-to-gateway and internal service contracts.
 * Never persists credentials in browser storage.
 */
export class WgmsApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly getAccessToken?: () => Promise<string | undefined> | string | undefined;

  constructor(options: WgmsApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.getAccessToken = options.getAccessToken;
  }

  async request<TResponse>(
    path: string,
    init: RequestInit & RequestCallOptions = {},
  ): Promise<TResponse> {
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    if (init.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    if (init.correlationId) {
      headers.set(CORRELATION_ID_HEADER, init.correlationId);
    }
    if (init.idempotencyKey) {
      headers.set(IDEMPOTENCY_KEY_HEADER, init.idempotencyKey);
    }
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers.set("authorization", `Bearer ${token}`);
      }
    }

    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method ?? "GET",
        body: init.body,
        headers,
        signal,
      });
    } catch (error) {
      throw new WgmsApiError({
        status: 0,
        code: "NETWORK_ERROR",
        message: error instanceof Error ? error.message : "Network request failed",
        correlationId: init.correlationId ?? null,
      });
    }

    if (response.status === 204) {
      return undefined as TResponse;
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      if (isErrorEnvelope(parsed)) {
        throw new WgmsApiError({
          status: response.status,
          code: parsed.error.code,
          message: parsed.error.message,
          fieldErrors: parsed.error.fieldErrors,
          correlationId: parsed.correlationId ?? init.correlationId ?? null,
        });
      }
      throw new WgmsApiError({
        status: response.status,
        code: "UNKNOWN_ERROR",
        message: `HTTP ${response.status} error`,
        correlationId: init.correlationId ?? null,
      });
    }

    return parsed as TResponse;
  }

  getHealthLive(options?: RequestCallOptions) {
    return this.request<HealthResponse>("/health/live", options);
  }

  getHealthReady(options?: RequestCallOptions) {
    return this.request<HealthResponse>("/health/ready", options);
  }

  listGifts(
    eventId: string,
    query: { cursor?: string; limit?: number } = {},
    options?: RequestCallOptions,
  ) {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const qs = params.toString();
    const suffix = qs.length > 0 ? `?${qs}` : "";
    return this.request<ApiSuccessEnvelope<GiftSummaryDto[], CursorPageMeta>>(
      `${API_PREFIX}/events/${encodeURIComponent(eventId)}/gifts${suffix}`,
      options,
    );
  }

  submitGift(
    eventId: string,
    payload: CreateGiftRequest,
    idempotencyKey: string,
    options?: Omit<RequestCallOptions, "idempotencyKey">,
  ) {
    return this.request<ApiSuccessEnvelope<GiftSummaryDto>>(
      `${API_PREFIX}/events/${encodeURIComponent(eventId)}/gifts`,
      {
        ...options,
        method: "POST",
        idempotencyKey,
        body: JSON.stringify(payload),
      },
    );
  }

  decideGift(
    eventId: string,
    giftId: string,
    payload: GiftDecisionRequest,
    idempotencyKey: string,
    options?: Omit<RequestCallOptions, "idempotencyKey">,
  ) {
    return this.request<ApiSuccessEnvelope<GiftDecisionReceipt>>(
      `${API_PREFIX}/events/${encodeURIComponent(eventId)}/gifts/${encodeURIComponent(giftId)}/decisions`,
      {
        ...options,
        method: "POST",
        idempotencyKey,
        body: JSON.stringify(payload),
      },
    );
  }

  getReportSummary(eventId: string, options?: RequestCallOptions) {
    return this.request<ApiSuccessEnvelope<ReportSummaryDto>>(
      `${API_PREFIX}/events/${encodeURIComponent(eventId)}/reports/summary`,
      options,
    );
  }
}
