import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { VerifiedAccessClaims } from "./jwt-verifier.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_INTERNAL_TOKEN_LENGTH = 32;
const DEFAULT_AUTHZ_TIMEOUT_MS = 2000;

export const SPOOFED_IDENTITY_HEADERS = [
  "x-actor-id",
  "x-session-id",
  "x-actor-permissions",
  "x-internal-service",
] as const;

const effectivePermissionsSchema = z.object({
  data: z.object({
    userId: z.string().uuid(),
    isActive: z.boolean(),
    authzVersion: z.number().int().positive(),
    platformPermissions: z.array(z.string()),
    eventPermissions: z.array(z.string()),
    eventRoles: z.array(z.string()).optional(),
    hasEventAccess: z.boolean(),
  }),
});

export type AuthoritativePermissionSnapshot = z.infer<typeof effectivePermissionsSchema>["data"];

export class AuthzUnauthenticatedError extends Error {
  readonly status = 401;
  readonly code = "UNAUTHENTICATED";

  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthzUnauthenticatedError";
  }
}

export class AuthzForbiddenError extends Error {
  readonly status = 403;
  readonly code = "FORBIDDEN";

  constructor(message = "Forbidden") {
    super(message);
    this.name = "AuthzForbiddenError";
  }
}

export class AuthzDependencyUnavailableError extends Error {
  readonly status = 503;
  readonly code = "SERVICE_UNAVAILABLE";

  constructor(message = "Authorization service unavailable") {
    super(message);
    this.name = "AuthzDependencyUnavailableError";
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Validates internal service-to-service Bearer tokens in constant time.
 */
export function verifyInternalServiceBearer(
  authorizationHeader: string | undefined,
  expectedToken: string | undefined,
): boolean {
  if (!expectedToken || expectedToken.length < MIN_INTERNAL_TOKEN_LENGTH) {
    return false;
  }
  const presented = typeof authorizationHeader === "string" ? authorizationHeader.trim() : "";
  const expectedHeader = `Bearer ${expectedToken}`;
  return timingSafeEqual(digest(expectedHeader), digest(presented));
}

/**
 * Strips untrusted identity-spoofing headers before forwarding public ingress requests upstream.
 */
export function stripSpoofedIdentityHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const blocked = new Set<string>([
    "authorization",
    "host",
    "connection",
    ...SPOOFED_IDENTITY_HEADERS,
  ]);
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalizedKey = key.toLowerCase();
    if (blocked.has(normalizedKey) || normalizedKey.startsWith("x-internal-")) {
      continue;
    }
    if (typeof value === "string") {
      cleaned[normalizedKey] = value;
    } else if (Array.isArray(value) && value.length > 0 && typeof value[0] === "string") {
      cleaned[normalizedKey] = value[0];
    }
  }
  return cleaned;
}

/**
 * Queries user-service authoritative permissions endpoint with fail-closed semantics.
 */
export async function fetchAuthoritativePermissions(params: {
  readonly userServiceOrigin: string;
  readonly internalServiceToken: string;
  readonly userId: string;
  readonly eventId?: string;
  readonly correlationId: string;
  readonly timeoutMs?: number;
}): Promise<AuthoritativePermissionSnapshot | null> {
  const url = new URL(
    `/internal/users/${encodeURIComponent(params.userId)}/permissions`,
    params.userServiceOrigin,
  );
  if (params.eventId) {
    url.searchParams.set("eventId", params.eventId);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        authorization: `Bearer ${params.internalServiceToken}`,
        "x-correlation-id": params.correlationId,
      },
      redirect: "error",
      signal: AbortSignal.timeout(params.timeoutMs ?? DEFAULT_AUTHZ_TIMEOUT_MS),
    });
  } catch {
    throw new AuthzDependencyUnavailableError();
  }

  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new AuthzDependencyUnavailableError();
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AuthzDependencyUnavailableError();
  }

  const parsed = effectivePermissionsSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AuthzDependencyUnavailableError();
  }
  return parsed.data.data;
}

export interface AuthorizeServiceRequestParams {
  readonly internalServiceBearerValid: boolean;
  readonly actorUserId?: string;
  readonly claims?: VerifiedAccessClaims;
  readonly scope: "SELF" | "PLATFORM" | "EVENT";
  readonly requiredPermission?: string;
  readonly routeEventId?: string;
  readonly bodyEventId?: string;
  readonly bodyEventIdScope?: string;
  readonly resolvePermissions: (
    userId: string,
    eventId?: string,
  ) => Promise<AuthoritativePermissionSnapshot | null>;
}

/**
 * Enforces Design §7.1 deny-by-default authorization, cross-scope ID checks,
 * active account/authzVersion verification, and scope-separated permissions.
 */
export async function authorizeServiceRequest(
  params: AuthorizeServiceRequestParams,
): Promise<AuthoritativePermissionSnapshot> {
  if (!params.internalServiceBearerValid && !params.claims) {
    throw new AuthzUnauthenticatedError();
  }

  const userId = params.claims?.sub ?? params.actorUserId;
  if (!userId || !UUID_REGEX.test(userId)) {
    throw new AuthzUnauthenticatedError();
  }

  if (params.scope === "EVENT") {
    if (!params.routeEventId || !UUID_REGEX.test(params.routeEventId)) {
      throw new AuthzForbiddenError("Missing or invalid event scope");
    }
    if (params.bodyEventId && params.bodyEventId !== params.routeEventId) {
      throw new AuthzForbiddenError("Cross-event resource identifier mismatch denied");
    }
    if (params.bodyEventIdScope && params.bodyEventIdScope !== params.routeEventId) {
      throw new AuthzForbiddenError("Cross-event resource identifier mismatch denied");
    }
  }

  const snapshot = await params.resolvePermissions(userId, params.routeEventId);
  if (!snapshot || !snapshot.isActive) {
    throw new AuthzUnauthenticatedError("Account is inactive or unknown");
  }

  if (params.claims && snapshot.authzVersion !== params.claims.authzVersion) {
    throw new AuthzUnauthenticatedError("Session authorization has been superseded");
  }

  if (params.scope === "SELF") {
    return snapshot;
  }

  if (params.scope === "PLATFORM") {
    if (
      params.requiredPermission &&
      !snapshot.platformPermissions.includes(params.requiredPermission)
    ) {
      throw new AuthzForbiddenError();
    }
    return snapshot;
  }

  // EVENT scope never accepts platform permissions as implicit event access (D03).
  if (!snapshot.hasEventAccess) {
    throw new AuthzForbiddenError();
  }
  if (params.requiredPermission && !snapshot.eventPermissions.includes(params.requiredPermission)) {
    throw new AuthzForbiddenError();
  }

  return snapshot;
}
