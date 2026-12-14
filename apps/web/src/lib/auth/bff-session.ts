import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getToken } from "next-auth/jwt";
import { getSessionCookieName } from "@/auth";
import { createBffTokenStore, type BffSessionTokens } from "@/lib/auth/bff-token-store";
import {
  fetchGatewayPlatformPermissions,
  fetchGatewayProfile,
  GatewayAuthError,
  refreshWithGateway,
} from "@/lib/auth/gateway-auth-client";
import { sanitizeCallbackUrl, shouldUseSecureSessionCookie } from "@/lib/auth/security";
import { parseWebServerEnv, resolveBffSecret, type WebServerEnv } from "@/lib/env";

const ACCESS_EXPIRY_LEEWAY_MS = 30_000;

export interface SafeShellUser {
  readonly theme: "light" | "dark" | "system";
  readonly id: string;
  readonly displayName: string;
  readonly emailNormalized: string;
}

// Opaque cache partition only. The cookie, tokens and session ID stay on the server.
export function sessionPartition(sessionId: string, userId: string, version: number) {
  return createHash("sha256")
    .update(JSON.stringify([sessionId, userId, version]))
    .digest("hex");
}

export type VerifiedBffSessionResult =
  | {
      readonly status: "authenticated";
      readonly user: SafeShellUser;
      readonly platformPermissions: readonly string[];
      readonly cachePartition: string;
      readonly bffSessionId: string;
      readonly accessToken: string;
    }
  | {
      readonly status: "unauthenticated";
      readonly reason?: "session_expired" | "session_revoked";
    }
  | {
      readonly status: "unavailable";
      readonly message: string;
    };

async function readServerBffSessionId(
  env: WebServerEnv,
  secret: string,
  cookieHeaderOverride?: string,
): Promise<string | null> {
  const useSecureCookie = shouldUseSecureSessionCookie(env);
  const cookieName = getSessionCookieName(useSecureCookie);
  let cookieHeader = cookieHeaderOverride;
  if (cookieHeader === undefined) {
    try {
      const cookieStore = await cookies();
      cookieHeader = cookieStore
        .getAll()
        .map((c) => `${c.name}=${c.value}`)
        .join("; ");
    } catch {
      return null;
    }
  }

  if (!cookieHeader) {
    return null;
  }

  try {
    const token = await getToken({
      req: { headers: { cookie: cookieHeader } },
      secret,
      cookieName,
      secureCookie: useSecureCookie,
    });
    return token && typeof token.bffSessionId === "string" ? token.bffSessionId : null;
  } catch {
    return null;
  }
}

async function refreshTokensSerialized(
  env: WebServerEnv,
  expected: BffSessionTokens,
  store: ReturnType<typeof createBffTokenStore>,
): Promise<BffSessionTokens | null> {
  return store.refresh(expected, async (latest) => {
    try {
      const rotated = await refreshWithGateway(env, latest.refreshToken);
      const nowMs = Date.now();
      const updated: BffSessionTokens = {
        bffSessionId: latest.bffSessionId,
        userId: latest.userId,
        sid: rotated.sessionId,
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        accessExpiresAtMs: nowMs + rotated.expiresIn * 1000,
        refreshExpiresAtMs: nowMs + rotated.refreshExpiresIn * 1000,
      };
      return updated;
    } catch (error) {
      if (error instanceof GatewayAuthError && (error.status === 401 || error.status === 403)) {
        return null;
      }
      throw error;
    }
  });
}

/**
 * Resolves and validates the server-side BFF session, silently performing a single-flight
 * refresh when approaching access expiry and failing closed on revocation or upstream outages.
 */
export async function getVerifiedBffSession(options?: {
  readonly cookieHeader?: string;
}): Promise<VerifiedBffSessionResult> {
  const env = parseWebServerEnv();
  const secret = resolveBffSecret(env);
  const store = createBffTokenStore(env, secret);

  const bffSessionId = await readServerBffSessionId(env, secret, options?.cookieHeader);
  if (!bffSessionId) {
    return { status: "unauthenticated" };
  }

  let current: BffSessionTokens | null;
  try {
    current = await store.get(bffSessionId);
  } catch {
    return { status: "unavailable", message: "Session store temporarily unavailable" };
  }
  if (!current) {
    return { status: "unauthenticated", reason: "session_expired" };
  }

  if (current.accessExpiresAtMs <= Date.now() + ACCESS_EXPIRY_LEEWAY_MS) {
    try {
      const refreshed = await refreshTokensSerialized(env, current, store);
      if (!refreshed) {
        return { status: "unauthenticated", reason: "session_revoked" };
      }
      current = refreshed;
    } catch {
      return { status: "unavailable", message: "Authentication service temporarily unavailable" };
    }
  }

  try {
    const [profile, platformPermissions] = await Promise.all([
      fetchGatewayProfile(env, current.accessToken),
      fetchGatewayPlatformPermissions(env, current.accessToken),
    ]);
    return {
      status: "authenticated",
      user: {
        id: profile.id,
        displayName: profile.displayName,
        emailNormalized: profile.emailNormalized,
        theme: profile.preferences?.theme ?? "system",
      },
      platformPermissions,
      cachePartition: sessionPartition(bffSessionId, profile.id, profile.authzVersion),
      bffSessionId,
      accessToken: current.accessToken,
    };
  } catch (error) {
    if (error instanceof GatewayAuthError && error.status === 401) {
      try {
        const refreshed = await refreshTokensSerialized(env, current, store);
        if (!refreshed) {
          return { status: "unauthenticated", reason: "session_revoked" };
        }
        const [profile, platformPermissions] = await Promise.all([
          fetchGatewayProfile(env, refreshed.accessToken),
          fetchGatewayPlatformPermissions(env, refreshed.accessToken),
        ]);
        return {
          status: "authenticated",
          user: {
            id: profile.id,
            displayName: profile.displayName,
            emailNormalized: profile.emailNormalized,
            theme: profile.preferences?.theme ?? "system",
          },
          platformPermissions,
          cachePartition: sessionPartition(bffSessionId, profile.id, profile.authzVersion),
          bffSessionId,
          accessToken: refreshed.accessToken,
        };
      } catch (retryError) {
        if (
          retryError instanceof GatewayAuthError &&
          (retryError.status === 401 || retryError.status === 403)
        ) {
          await store.delete(bffSessionId);
          return { status: "unauthenticated", reason: "session_revoked" };
        }
        return { status: "unavailable", message: "Service temporarily unavailable" };
      }
    }
    return { status: "unavailable", message: "Service temporarily unavailable" };
  }
}

/**
 * Enforces an authenticated BFF session in Server Components, redirecting safely to /login on failure.
 */
export async function requireServerSession(callbackPath?: string) {
  let resolvedPath = callbackPath;
  if (!resolvedPath) {
    try {
      const headerStore = await headers();
      resolvedPath = headerStore.get("x-wgms-pathname") ?? "/dashboard";
    } catch {
      resolvedPath = "/dashboard";
    }
  }

  const safeCallback = sanitizeCallbackUrl(resolvedPath, "/dashboard");
  const session = await getVerifiedBffSession();
  if (session.status === "unauthenticated") {
    const query = new URLSearchParams({ callbackUrl: safeCallback });
    if (session.reason) {
      query.set("reason", session.reason);
    }
    redirect(`/login?${query.toString()}`);
  }

  if (session.status === "unavailable") {
    const query = new URLSearchParams({
      callbackUrl: safeCallback,
      reason: "service_unavailable",
    });
    redirect(`/login?${query.toString()}`);
  }

  return session;
}

export async function requireProtectedSession(callbackPath?: string) {
  const session = await requireServerSession(callbackPath);
  return {
    user: session.user,
    platformPermissions: session.platformPermissions,
    cachePartition: session.cachePartition,
  };
}
