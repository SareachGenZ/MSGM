import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  authorizeServiceRequest,
  AuthzDependencyUnavailableError,
  AuthzForbiddenError,
  AuthzUnauthenticatedError,
  EdDsaJwtVerifier,
  extractBearerToken,
  fetchAuthoritativePermissions,
  JwtVerificationError,
  stripSpoofedIdentityHeaders,
  type VerifiedAccessClaims,
} from "@wgms/authz";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../config/env.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PUBLIC_AUTH_POST_PATHS = new Set<string>([
  "/auth/login",
  "/auth/refresh",
  "/auth/logout",
  "/auth/register",
  "/auth/verify-email",
  "/auth/forgot-password",
  "/auth/reset-password",
]);

interface RoutePolicy {
  readonly scope: "SELF" | "PLATFORM" | "EVENT";
  readonly requiredPermission?: string;
  readonly additionalPermissions?: readonly string[];
  readonly routeEventId?: string;
  readonly upstream:
    | "auth"
    | "user"
    | "audit"
    | "event"
    | "guest"
    | "gift"
    | "file"
    | "collection"
    | "notification"
    | "invitation"
    | "reporting"
    | "unimplemented";
}

export interface GatewayProxyRequest {
  readonly method: string;
  readonly originalUrl: string;
  readonly rawBody?: Buffer;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body?: unknown;
}

export interface GatewayProxyResult {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

function resolveCorrelationId(headerValue: string | string[] | undefined): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw === "string" && UUID_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return randomUUID();
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  correlationId: string,
): GatewayProxyResult {
  return {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-correlation-id": correlationId,
    },
    body: {
      error: {
        code,
        message,
        fieldErrors: [],
      },
      correlationId,
    },
  };
}

function extractBodyScopeIds(
  body: unknown,
  queryEventId: string | null,
): { bodyEventId?: string; bodyEventIdScope?: string } {
  let bodyEventId: string | undefined;
  let bodyEventIdScope: string | undefined;

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    if ("eventId" in record && record.eventId !== undefined && record.eventId !== null) {
      bodyEventId = typeof record.eventId === "string" ? record.eventId : "__INVALID__";
    }
    if (
      "eventIdScope" in record &&
      record.eventIdScope !== undefined &&
      record.eventIdScope !== null
    ) {
      bodyEventIdScope =
        typeof record.eventIdScope === "string" ? record.eventIdScope : "__INVALID__";
    }
  }

  if (!bodyEventId && queryEventId !== null) {
    bodyEventId = queryEventId;
  }

  return { bodyEventId, bodyEventIdScope };
}

function classifyAuthenticatedRoute(method: string, pathname: string): RoutePolicy {
  const upperMethod = method.toUpperCase();

  if (
    (upperMethod === "GET" && pathname === "/auth/sessions") ||
    (upperMethod === "DELETE" && /^\/auth\/sessions\/[^/]+$/.test(pathname))
  ) {
    return { scope: "SELF", upstream: "auth" };
  }

  if (
    (upperMethod === "GET" && pathname === "/notifications") ||
    (upperMethod === "POST" &&
      (pathname === "/notifications/read-all" ||
        /^\/notifications\/[a-f0-9-]{36}\/read$/i.test(pathname))) ||
    (["GET", "PATCH"].includes(upperMethod) && pathname === "/me/notification-preferences")
  )
    return { scope: "SELF", upstream: "notification" };

  if (
    ((upperMethod === "GET" || upperMethod === "PATCH") &&
      (pathname === "/me" || pathname === "/me/preferences")) ||
    (upperMethod === "GET" && pathname === "/me/permissions")
  ) {
    return { scope: "SELF", upstream: "user" };
  }

  if (upperMethod === "GET" && (pathname === "/users" || /^\/users\/[^/]+$/.test(pathname))) {
    return { scope: "PLATFORM", requiredPermission: "users.manage", upstream: "user" };
  }

  if (
    upperMethod === "GET" &&
    (pathname === "/permissions" || pathname === "/roles" || /^\/roles\/[^/]+$/.test(pathname))
  ) {
    return { scope: "PLATFORM", requiredPermission: "roles.read", upstream: "user" };
  }

  if (
    (upperMethod === "POST" && pathname === "/users") ||
    (upperMethod === "PATCH" && /^\/users\/[^/]+$/.test(pathname)) ||
    (upperMethod === "POST" && /^\/users\/[^/]+\/(activate|deactivate)$/.test(pathname))
  ) {
    return { scope: "PLATFORM", requiredPermission: "users.manage", upstream: "user" };
  }

  if (
    (upperMethod === "POST" && pathname === "/roles") ||
    (upperMethod === "PATCH" && /^\/roles\/[^/]+$/.test(pathname)) ||
    (upperMethod === "PUT" && /^\/roles\/[^/]+\/permissions$/.test(pathname)) ||
    (upperMethod === "POST" && /^\/users\/[^/]+\/platform-roles$/.test(pathname)) ||
    (upperMethod === "DELETE" && /^\/users\/[^/]+\/platform-roles\/[^/]+$/.test(pathname))
  ) {
    return { scope: "PLATFORM", requiredPermission: "roles.manage", upstream: "user" };
  }

  if (upperMethod === "GET" && pathname === "/admin/audit-logs") {
    return { scope: "PLATFORM", requiredPermission: "audit.read.platform", upstream: "audit" };
  }

  if (pathname === "/events") {
    if (upperMethod === "GET") return { scope: "SELF", upstream: "event" };
    if (upperMethod === "POST")
      return { scope: "PLATFORM", requiredPermission: "events.create", upstream: "event" };
  }
  const eventMatch = /^\/events\/([^/]+)(\/.*)?$/.exec(pathname);
  if (eventMatch) {
    const routeEventId = eventMatch[1];
    const subPath = eventMatch[2] ?? "";
    if (upperMethod === "GET" && /^\/gifts\/[0-9a-f-]{36}\/history$/i.test(subPath))
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "gifts.history",
        upstream: "gift",
      };
    if (upperMethod === "GET" && /^\/collection-sessions\/[0-9a-f-]{36}\/summary$/i.test(subPath))
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "collection.manage",
        upstream: "gift",
      };
    if (upperMethod === "GET" && subPath === "/assignments/collectors")
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "collection.assign",
        upstream: "user",
      };
    if (upperMethod === "GET" && subPath === "/review-queue")
      return { scope: "EVENT", routeEventId, requiredPermission: "gifts.verify", upstream: "gift" };
    if (upperMethod === "POST" && /^\/gifts\/[0-9a-f-]{36}\/decisions$/i.test(subPath))
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "gifts.verify",
        upstream: "collection",
      };
    if (
      (["GET", "POST"].includes(upperMethod) &&
        /^\/collection-sessions\/[0-9a-f-]{36}\/assignments$/.test(subPath)) ||
      (upperMethod === "DELETE" &&
        /^\/collection-sessions\/[0-9a-f-]{36}\/assignments\/[0-9a-f-]{36}$/.test(subPath))
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "collection.assign",
        upstream: "collection",
      };
    if (
      (["GET", "POST"].includes(upperMethod) && subPath === "/collection-sessions") ||
      (upperMethod === "GET" && /^\/collection-sessions\/[0-9a-f-]{36}$/.test(subPath)) ||
      (upperMethod === "POST" &&
        /^\/collection-sessions\/[0-9a-f-]{36}\/(open|close|reopen)$/.test(subPath))
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "collection.manage",
        upstream: "collection",
      };
    if (
      upperMethod === "GET" &&
      (subPath === "/gifts" || /^\/gifts\/(options|[0-9a-f-]{36})$/i.test(subPath))
    ) {
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: subPath === "/gifts/options" ? "gifts.submit" : "gifts.read",
        upstream: "gift",
      };
    }
    if (
      upperMethod === "POST" &&
      (subPath === "/gifts" || /^\/gifts\/[0-9a-f-]{36}\/resubmit$/i.test(subPath))
    ) {
      return { scope: "EVENT", routeEventId, requiredPermission: "gifts.submit", upstream: "gift" };
    }
    if (upperMethod === "POST" && /^\/gifts\/[0-9a-f-]{36}\/corrections$/i.test(subPath))
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "gifts.correct.request",
        upstream: "gift",
      };
    if (
      upperMethod === "POST" &&
      /^\/gifts\/[0-9a-f-]{36}\/corrections\/[0-9a-f-]{36}\/decision$/i.test(subPath)
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "gifts.correct.approve",
        upstream: "gift",
      };
    if (upperMethod === "POST" && subPath === "/transitions")
      return {
        scope: "EVENT",
        routeEventId,
        upstream: "event",
        requiredPermission: "events.transition",
      };

    if (
      (upperMethod === "GET" || upperMethod === "PATCH") &&
      (subPath === "" || subPath === "/settings")
    ) {
      return {
        scope: "EVENT",
        routeEventId,
        upstream: "event",
        requiredPermission:
          subPath === "/settings"
            ? "settings.event.manage"
            : upperMethod === "GET"
              ? "events.read"
              : "events.update",
      };
    }
    if (
      (upperMethod === "POST" &&
        (subPath === "/reports/exports" ||
          /^\/reports\/exports\/[a-f0-9-]{36}\/download$/i.test(subPath))) ||
      (upperMethod === "GET" && /^\/reports\/exports\/[a-f0-9-]{36}$/i.test(subPath))
    ) {
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "reports.export",
        additionalPermissions: ["reports.read"],
        upstream: "reporting",
      };
    }
    if (
      upperMethod === "POST" &&
      /^\/files\/(?:upload-intents|[a-f0-9-]{36}\/complete)$/i.test(subPath)
    )
      return { scope: "EVENT", routeEventId, requiredPermission: "files.upload", upstream: "file" };
    if (
      (upperMethod === "POST" && /^\/files\/[a-f0-9-]{36}\/download$/i.test(subPath)) ||
      (upperMethod === "GET" && /^\/files\/[a-f0-9-]{36}\/content$/i.test(subPath))
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "files.download",
        upstream: "file",
      };
    if (upperMethod === "DELETE" && /^\/files\/[a-f0-9-]{36}$/i.test(subPath))
      return { scope: "EVENT", routeEventId, requiredPermission: "files.delete", upstream: "file" };
    if (
      (upperMethod === "GET" &&
        /^\/invitations\/[a-f0-9-]{36}\/rsvp(?:\/history)?$/i.test(subPath)) ||
      (upperMethod === "PUT" && /^\/invitations\/[a-f0-9-]{36}\/rsvp$/i.test(subPath))
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: upperMethod === "PUT" ? "rsvp.write" : "rsvp.read",
        upstream: "invitation",
      };
    if (
      (subPath === "/invitations" && ["GET", "POST"].includes(upperMethod)) ||
      (["GET", "PATCH"].includes(upperMethod) && /^\/invitations\/[a-f0-9-]{36}$/i.test(subPath)) ||
      (upperMethod === "POST" &&
        /^\/invitations\/[a-f0-9-]{36}\/(send|resend|cancel|rotate-reference)$/i.test(subPath))
    )
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "invitations.manage",
        upstream: "invitation",
      };
    if (upperMethod === "GET" && subPath === "/dashboard")
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "dashboard.read",
        upstream: "reporting",
      };
    if (upperMethod === "GET" && subPath === "/reports/summary")
      return {
        scope: "EVENT",
        routeEventId,
        requiredPermission: "reports.read",
        upstream: "reporting",
      };
    if (upperMethod === "GET" && subPath === "/audit-logs") {
      return {
        scope: "EVENT",
        requiredPermission: "audit.read.event",
        routeEventId,
        upstream: "audit",
      };
    }

    if (upperMethod === "GET" && subPath === "/assignments") {
      return {
        scope: "EVENT",
        requiredPermission: "staff.manage",
        routeEventId,
        upstream: "user",
      };
    }

    if (
      (upperMethod === "POST" && subPath === "/assignments") ||
      ((upperMethod === "PATCH" || upperMethod === "DELETE") &&
        /^\/assignments\/[^/]+$/.test(subPath))
    ) {
      return {
        scope: "EVENT",
        requiredPermission: "staff.manage",
        routeEventId,
        upstream: "user",
      };
    }

    if (upperMethod === "GET" && subPath === "/guests/export") {
      return {
        scope: "EVENT",
        requiredPermission: "reports.export",
        additionalPermissions: ["guests.read"],
        routeEventId,
        upstream: "guest",
      };
    }

    if (
      (upperMethod === "GET" && (subPath === "/guests" || /^\/guests\/[^/]+$/.test(subPath))) ||
      (upperMethod === "POST" && subPath === "/guests") ||
      (upperMethod === "PATCH" && /^\/guests\/[^/]+$/.test(subPath)) ||
      (upperMethod === "POST" && /^\/guests\/[^/]+\/archive$/.test(subPath))
    ) {
      const requiredPermission = subPath.endsWith("/archive")
        ? "guests.archive"
        : upperMethod === "GET"
          ? "guests.read"
          : "guests.write";
      return {
        scope: "EVENT",
        requiredPermission,
        routeEventId,
        upstream: "guest",
      };
    }

    if (
      ((upperMethod === "GET" || upperMethod === "POST") &&
        (subPath === "/guest-categories" || subPath === "/guest-groups")) ||
      ((upperMethod === "PATCH" || upperMethod === "DELETE") &&
        (/^\/guest-categories\/[^/]+$/.test(subPath) || /^\/guest-groups\/[^/]+$/.test(subPath))) ||
      (upperMethod === "GET" && /^\/guest-groups\/[^/]+\/members$/.test(subPath)) ||
      ((upperMethod === "PUT" || upperMethod === "DELETE") &&
        /^\/guest-groups\/[^/]+\/members\/[^/]+$/.test(subPath))
    ) {
      return {
        scope: "EVENT",
        requiredPermission: "groups.manage",
        routeEventId,
        upstream: "guest",
      };
    }

    if (
      (upperMethod === "POST" &&
        (subPath === "/guest-imports" || subPath === "/guest-imports/preview")) ||
      (upperMethod === "GET" &&
        (subPath === "/guest-imports" ||
          /^\/guest-imports\/(?!preview$)[^/]+$/.test(subPath) ||
          /^\/guest-imports\/(?!preview$)[^/]+\/errors$/.test(subPath)))
    ) {
      return {
        scope: "EVENT",
        requiredPermission: "guests.import",
        routeEventId,
        upstream: "guest",
      };
    }

    return { scope: "EVENT", routeEventId, upstream: "unimplemented" };
  }

  return { scope: "SELF", upstream: "unimplemented" };
}

function isInternalPath(pathname: string): boolean {
  return (
    pathname === "/internal" || pathname.startsWith("/internal/") || pathname.includes("/internal/")
  );
}

function mapAuthError(error: unknown, correlationId: string): GatewayProxyResult | null {
  if (error instanceof JwtVerificationError || error instanceof AuthzUnauthenticatedError) {
    return errorResponse(401, "UNAUTHENTICATED", "Authentication required", correlationId);
  }
  if (error instanceof AuthzForbiddenError) {
    return errorResponse(403, "FORBIDDEN", error.message || "Forbidden", correlationId);
  }
  if (error instanceof AuthzDependencyUnavailableError) {
    return errorResponse(
      503,
      "SERVICE_UNAVAILABLE",
      "Authorization service unavailable",
      correlationId,
    );
  }
  return null;
}

/**
 * Enforces gateway perimeter authentication, session state, RBAC authorization,
 * cross-scope ID checks, and identity header sanitization before proxying upstream.
 */
@Injectable()
export class GatewayProxyService {
  private readonly verifier: EdDsaJwtVerifier | null;

  constructor(@Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv) {
    const jwksUrl =
      env.JWKS_URL ??
      (env.AUTH_SERVICE_ORIGIN ? `${env.AUTH_SERVICE_ORIGIN}/.well-known/jwks.json` : undefined);
    this.verifier = jwksUrl
      ? new EdDsaJwtVerifier({
          jwksUrl,
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        })
      : null;
  }

  async handleApiRequest(req: GatewayProxyRequest): Promise<GatewayProxyResult> {
    const correlationId = resolveCorrelationId(req.headers["x-correlation-id"]);
    const parsedUrl = new URL(req.originalUrl, "http://gateway.local");
    const subPath =
      parsedUrl.pathname.replace(/^\/api\/v1(?=\/|$)/, "").replace(/\/{2,}/g, "/") || "/";

    if (isInternalPath(subPath)) {
      return errorResponse(404, "NOT_FOUND", "Resource not found", correlationId);
    }

    const upperMethod = req.method.toUpperCase();
    if (
      upperMethod === "POST" &&
      subPath === "/webhooks/resend" &&
      this.env.RESEND_WEBHOOK_ENABLED === "true"
    ) {
      return this.resendWebhook(req, correlationId);
    }
    if (upperMethod === "POST" && PUBLIC_AUTH_POST_PATHS.has(subPath)) {
      return this.forwardToPublicAuth(req, subPath, parsedUrl.search, correlationId);
    }

    const rawAuthHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;
    const accessToken = extractBearerToken(rawAuthHeader);
    if (!accessToken) {
      return errorResponse(401, "UNAUTHENTICATED", "Authentication required", correlationId);
    }

    if (!this.verifier) {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Authentication service unavailable",
        correlationId,
      );
    }

    let claims: VerifiedAccessClaims;
    try {
      claims = await this.verifier.verifyAccessToken(accessToken);
      await this.verifyUpstreamSession(accessToken, correlationId);
    } catch (error) {
      const mapped = mapAuthError(error, correlationId);
      if (mapped) return mapped;
      throw error;
    }

    const policy = classifyAuthenticatedRoute(upperMethod, subPath);
    // A signing key alone cannot confirm a collector's session is still active.
    if (
      (policy.upstream === "notification" ||
        policy.upstream === "file" ||
        policy.upstream === "gift" ||
        policy.upstream === "collection" ||
        policy.requiredPermission === "collection.assign") &&
      !this.env.AUTH_SERVICE_ORIGIN
    ) {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Session verification unavailable",
        correlationId,
      );
    }
    const queryEventId = parsedUrl.searchParams.get("eventId");
    const { bodyEventId, bodyEventIdScope } = extractBodyScopeIds(req.body, queryEventId);

    try {
      await this.authorizeRoute(policy, claims, bodyEventId, bodyEventIdScope, correlationId);
    } catch (error) {
      const mapped = mapAuthError(error, correlationId);
      if (mapped) return mapped;
      throw error;
    }

    if (policy.upstream === "unimplemented") {
      return errorResponse(404, "NOT_FOUND", "Resource not found", correlationId);
    }

    if (policy.upstream === "auth") {
      return this.forwardToAuthenticatedAuth(
        req,
        subPath,
        parsedUrl.search,
        accessToken,
        correlationId,
      );
    }

    const services = {
      user: [this.env.USER_SERVICE_ORIGIN, "User"],
      event: [this.env.EVENT_SERVICE_ORIGIN, "Event"],
      guest: [this.env.GUEST_SERVICE_ORIGIN, "Guest"],
      audit: [this.env.AUDIT_SERVICE_ORIGIN, "Audit"],
      notification: [this.env.NOTIFICATION_SERVICE_ORIGIN, "Notification"],
      invitation: [this.env.INVITATION_SERVICE_ORIGIN, "Invitation"],
      file: [this.env.FILE_SERVICE_ORIGIN, "File"],
      reporting: [this.env.REPORTING_SERVICE_ORIGIN, "Reporting"],
      collection: [this.env.COLLECTION_SERVICE_ORIGIN, "Collection"],
      gift: [this.env.GIFT_SERVICE_ORIGIN, "Gift"],
    } as const;
    const [origin, label] = services[policy.upstream];
    return this.forwardToInternalService(
      origin,
      label,
      req,
      subPath,
      parsedUrl.search,
      claims,
      correlationId,
    );
  }

  // This provider route has no browser session. Forward only the signed bytes and Svix headers.
  private async resendWebhook(
    req: GatewayProxyRequest,
    correlationId: string,
  ): Promise<GatewayProxyResult> {
    const { NOTIFICATION_SERVICE_ORIGIN: origin, INTERNAL_SERVICE_TOKEN: token } = this.env;
    const unavailable = () =>
      errorResponse(503, "SERVICE_UNAVAILABLE", "Webhook unavailable", correlationId);
    if (!origin || !token) return unavailable();
    if (
      !req.rawBody?.length ||
      req.rawBody.length > 98304 ||
      req.headers["content-encoding"] ||
      !/^application\/json(?:;|$)/i.test(String(req.headers["content-type"]))
    )
      return errorResponse(400, "BAD_REQUEST", "Invalid webhook", correlationId);
    const headers = new Headers({
      "content-type": "application/json",
      authorization: "Bearer " + token,
      "x-correlation-id": correlationId,
    });
    for (const name of ["svix-id", "svix-timestamp", "svix-signature"]) {
      const value = req.headers[name];
      if (typeof value !== "string" || value.length > 1024)
        return errorResponse(401, "UNAUTHENTICATED", "Invalid signature", correlationId);
      headers.set(name, value);
    }
    try {
      const res = await fetch(new URL("/internal/webhooks/resend", origin), {
        method: "POST",
        headers,
        body: new Uint8Array(req.rawBody),
        redirect: "error",
        signal: AbortSignal.timeout(this.env.UPSTREAM_TIMEOUT_MS),
      });
      if (res.status === 204)
        return {
          status: 204,
          headers: { "cache-control": "no-store", "x-correlation-id": correlationId },
          body: undefined,
        };
      if (res.status === 401)
        return errorResponse(401, "UNAUTHENTICATED", "Invalid signature", correlationId);
      if (res.status === 400)
        return errorResponse(400, "BAD_REQUEST", "Invalid webhook", correlationId);
      return unavailable();
    } catch {
      return unavailable();
    }
  }

  private async verifyUpstreamSession(accessToken: string, correlationId: string): Promise<void> {
    if (!this.env.AUTH_SERVICE_ORIGIN || !this.env.INTERNAL_SERVICE_TOKEN) {
      return;
    }

    const verifyUrl = new URL("/internal/sessions/verify", this.env.AUTH_SERVICE_ORIGIN);
    let response: Response;
    try {
      response = await fetch(verifyUrl, {
        method: "GET",
        headers: {
          authorization: `Bearer ${this.env.INTERNAL_SERVICE_TOKEN}`,
          "x-access-token": accessToken,
          "x-correlation-id": correlationId,
        },
        redirect: "error",
        signal: AbortSignal.timeout(this.env.UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      throw new AuthzDependencyUnavailableError("Session verification service unavailable");
    }

    if (response.status === 401) {
      throw new AuthzUnauthenticatedError();
    }
    if (!response.ok) {
      throw new AuthzDependencyUnavailableError("Session verification service unavailable");
    }
  }

  private async authorizeRoute(
    policy: RoutePolicy,
    claims: VerifiedAccessClaims,
    bodyEventId: string | undefined,
    bodyEventIdScope: string | undefined,
    correlationId: string,
  ): Promise<void> {
    const userServiceOrigin = this.env.USER_SERVICE_ORIGIN;
    const internalToken = this.env.INTERNAL_SERVICE_TOKEN;

    if (!userServiceOrigin || !internalToken) {
      if (policy.scope === "PLATFORM" || policy.scope === "EVENT" || policy.upstream === "user") {
        throw new AuthzDependencyUnavailableError();
      }
      return;
    }

    const snapshot = await authorizeServiceRequest({
      internalServiceBearerValid: true,
      claims,
      scope: policy.scope,
      requiredPermission: policy.requiredPermission,
      routeEventId: policy.routeEventId,
      bodyEventId,
      bodyEventIdScope,
      resolvePermissions: (userId, eventId) =>
        fetchAuthoritativePermissions({
          userServiceOrigin,
          internalServiceToken: internalToken,
          userId,
          eventId,
          correlationId,
          timeoutMs: this.env.UPSTREAM_TIMEOUT_MS,
        }),
    });

    if (
      policy.additionalPermissions &&
      policy.additionalPermissions.some((perm) => !snapshot.eventPermissions.includes(perm))
    ) {
      throw new AuthzForbiddenError();
    }
  }

  private async forwardToPublicAuth(
    req: GatewayProxyRequest,
    subPath: string,
    search: string,
    correlationId: string,
  ): Promise<GatewayProxyResult> {
    if (!this.env.AUTH_SERVICE_ORIGIN) {
      return errorResponse(503, "SERVICE_UNAVAILABLE", "Auth service unavailable", correlationId);
    }

    const headers = stripSpoofedIdentityHeaders(req.headers);
    headers["x-correlation-id"] = correlationId;

    if (subPath === "/auth/logout") {
      const authHeader = Array.isArray(req.headers.authorization)
        ? req.headers.authorization[0]
        : req.headers.authorization;
      if (typeof authHeader === "string" && authHeader.trim().length > 0) {
        headers.authorization = authHeader.trim();
      }
    }

    return this.proxyHttpRequest(
      this.env.AUTH_SERVICE_ORIGIN,
      subPath,
      search,
      req.method,
      headers,
      req.body,
      correlationId,
    );
  }

  private async forwardToAuthenticatedAuth(
    req: GatewayProxyRequest,
    subPath: string,
    search: string,
    accessToken: string,
    correlationId: string,
  ): Promise<GatewayProxyResult> {
    if (!this.env.AUTH_SERVICE_ORIGIN) {
      return errorResponse(503, "SERVICE_UNAVAILABLE", "Auth service unavailable", correlationId);
    }

    const headers = stripSpoofedIdentityHeaders(req.headers);
    headers.authorization = `Bearer ${accessToken}`;
    headers["x-correlation-id"] = correlationId;

    return this.proxyHttpRequest(
      this.env.AUTH_SERVICE_ORIGIN,
      subPath,
      search,
      req.method,
      headers,
      req.body,
      correlationId,
    );
  }

  private async forwardToInternalService(
    origin: string | undefined,
    label: string,
    req: GatewayProxyRequest,
    subPath: string,
    search: string,
    claims: VerifiedAccessClaims,
    correlationId: string,
  ): Promise<GatewayProxyResult> {
    if (!origin || !this.env.INTERNAL_SERVICE_TOKEN) {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        `${label} service unavailable`,
        correlationId,
      );
    }

    const headers = stripSpoofedIdentityHeaders(req.headers);
    headers.authorization = `Bearer ${this.env.INTERNAL_SERVICE_TOKEN}`;
    headers["x-actor-id"] = claims.sub;
    headers["x-session-id"] = claims.sid;
    headers["x-correlation-id"] = correlationId;

    return this.proxyHttpRequest(
      origin,
      subPath,
      search,
      req.method,
      headers,
      req.body,
      correlationId,
    );
  }

  private async proxyHttpRequest(
    origin: string,
    subPath: string,
    search: string,
    method: string,
    headers: Record<string, string>,
    rawBody: unknown,
    correlationId: string,
  ): Promise<GatewayProxyResult> {
    const targetUrl = new URL(`${subPath}${search}`, origin);
    const outgoingHeaders: Record<string, string> = { ...headers };
    delete outgoingHeaders["content-length"];
    delete outgoingHeaders["transfer-encoding"];

    const upperMethod = method.toUpperCase();
    let encodedBody: string | undefined;
    if (upperMethod !== "GET" && upperMethod !== "HEAD") {
      const hasContentType = typeof outgoingHeaders["content-type"] === "string";
      if (
        rawBody !== undefined &&
        (hasContentType ||
          typeof rawBody !== "object" ||
          Object.keys(rawBody as Record<string, unknown>).length > 0)
      ) {
        if (typeof rawBody === "string") {
          encodedBody = rawBody;
        } else {
          encodedBody = JSON.stringify(rawBody);
          outgoingHeaders["content-type"] = "application/json";
        }
      }
    }

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetch(targetUrl, {
        method: upperMethod,
        headers: outgoingHeaders,
        body: encodedBody,
        redirect: "error",
        signal: AbortSignal.timeout(this.env.UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      return errorResponse(
        503,
        "SERVICE_UNAVAILABLE",
        "Upstream service unavailable",
        correlationId,
      );
    }

    const responseHeaders: Record<string, string> = {
      "x-correlation-id": upstreamResponse.headers.get("x-correlation-id") ?? correlationId,
    };
    const contentType = upstreamResponse.headers.get("content-type");
    if (contentType) {
      responseHeaders["content-type"] = contentType;
    }
    const cacheControl = upstreamResponse.headers.get("cache-control");
    if (cacheControl) {
      responseHeaders["cache-control"] = cacheControl;
    }
    const contentDisposition = upstreamResponse.headers.get("content-disposition");
    if (contentDisposition) {
      responseHeaders["content-disposition"] = contentDisposition;
    }
    const contentTypeOptions = upstreamResponse.headers.get("x-content-type-options");
    if (contentTypeOptions) {
      responseHeaders["x-content-type-options"] = contentTypeOptions;
    }

    const rawBuffer = Buffer.from(await upstreamResponse.arrayBuffer());
    if (
      upstreamResponse.ok &&
      contentDisposition?.startsWith("attachment;") &&
      (contentType === "application/pdf" ||
        contentType === "image/jpeg" ||
        contentType === "image/png" ||
        contentType === "image/webp" ||
        contentType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    ) {
      return { status: upstreamResponse.status, headers: responseHeaders, body: rawBuffer };
    }
    const text = rawBuffer.toString("utf8");
    let body: unknown = text;
    if (text.length === 0) {
      body = undefined;
    } else if (contentType?.includes("application/json")) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    return {
      status: upstreamResponse.status,
      headers: responseHeaders,
      body,
    };
  }
}
