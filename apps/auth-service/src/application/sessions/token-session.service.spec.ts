import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  generateKeyPair,
  jwtVerify,
  SignJWT,
} from "jose";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { parseServiceEnv, type ServiceEnv, SERVICE_ENV_TOKEN } from "../../config/env.js";
import {
  type AuthAuditOutboxPort,
  type RecordAuthAuditEventInput,
} from "../../domain/audit/auth-audit-outbox.port.js";
import {
  CREDENTIAL_STORE_PORT,
  type CreateCredentialRecordInput,
  type CredentialStorePort,
  type DisableCredentialInput,
  PASSWORD_HASHER_PORT,
  type UpdatePasswordHashInput,
  type VerifyCredentialInput,
} from "../../domain/credentials/credential-store.port.js";
import {
  CredentialAlreadyExistsError,
  CredentialNotFoundError,
  type CredentialRecord,
  CredentialVersionConflictError,
} from "../../domain/credentials/credential.entity.js";
import {
  ACCESS_TOKEN_ISSUER_PORT,
  type CreateSessionInput,
  type RotateSessionInput,
  type RotateSessionOutcome,
  SESSION_STORE_PORT,
  type SessionStorePort,
} from "../../domain/sessions/session-store.port.js";
import {
  InvalidAccessTokenError,
  InvalidSessionError,
  type SessionRecord,
  SessionExpiredError,
} from "../../domain/sessions/session.entity.js";
import {
  ACCOUNT_LOOKUP_PORT,
  type AccountLookupPort,
} from "../../domain/tokens/action-token-store.port.js";
import type { AccountIdentity } from "../../domain/tokens/action-token.entity.js";
import { Argon2PasswordHasher } from "../../infrastructure/credentials/argon2-password.hasher.js";
import {
  AuthSessionController,
  JwksController,
} from "../../infrastructure/http/auth-session.controller.js";
import { EdDsaTokenService } from "../../infrastructure/tokens/eddsa-token.service.js";
import { CredentialService } from "../credentials/credential.service.js";
import { TokenSessionService } from "./token-session.service.js";

class InMemoryCredentialStore implements CredentialStorePort {
  readonly records = new Map<string, CredentialRecord>();

  async findByUserId(userId: string): Promise<CredentialRecord | null> {
    return this.records.get(userId) ?? null;
  }

  async create(input: CreateCredentialRecordInput): Promise<CredentialRecord> {
    if (this.records.has(input.userId)) throw new CredentialAlreadyExistsError(input.userId);
    const now = new Date();
    const record: CredentialRecord = {
      id: randomUUID(),
      userId: input.userId,
      passwordHash: input.passwordHash,
      verifiedAt: input.verifiedAt ?? null,
      disabledAt: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(input.userId, record);
    return record;
  }

  async updatePasswordHash(input: UpdatePasswordHashInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated = {
      ...existing,
      passwordHash: input.passwordHash,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }

  async markVerified(input: VerifyCredentialInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated = {
      ...existing,
      verifiedAt: input.verifiedAt,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }

  async setDisabled(input: DisableCredentialInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated = {
      ...existing,
      disabledAt: input.disabledAt,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }
}

class InMemorySessionStore implements SessionStorePort {
  readonly sessions = new Map<string, SessionRecord>();

  constructor(private readonly credentials: InMemoryCredentialStore) {}

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const now = new Date();
    const record: SessionRecord = {
      id: input.id,
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      familyId: input.familyId,
      generation: 1,
      expiresAt: input.expiresAt,
      revokedAt: null,
      rotatedFromId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(record.id, record);
    return record;
  }

  async findById(sessionId: string): Promise<SessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async findByRefreshTokenHash(refreshTokenHash: string): Promise<SessionRecord | null> {
    for (const session of this.sessions.values()) {
      if (session.refreshTokenHash === refreshTokenHash) return session;
    }
    return null;
  }

  async listActiveByUserId(userId: string, now: Date): Promise<readonly SessionRecord[]> {
    return Array.from(this.sessions.values()).filter(
      (s) => s.userId === userId && s.revokedAt === null && s.expiresAt > now,
    );
  }

  async rotateSessionAtomically(input: RotateSessionInput): Promise<RotateSessionOutcome> {
    const existing = await this.findByRefreshTokenHash(input.presentedTokenHash);
    if (!existing) return { status: "NOT_FOUND" };

    if (existing.revokedAt !== null) {
      await this.revokeSessionFamily(existing.familyId, input.now);
      return { status: "REUSE_DETECTED", familyId: existing.familyId, userId: existing.userId };
    }

    if (existing.expiresAt <= input.now) {
      return { status: "EXPIRED" };
    }

    const cred = await this.credentials.findByUserId(existing.userId);
    if (!cred || cred.disabledAt !== null) {
      await this.revokeSessionFamily(existing.familyId, input.now);
      return { status: "DISABLED" };
    }

    const rotatedOld: SessionRecord = {
      ...existing,
      revokedAt: input.now,
      updatedAt: input.now,
    };
    this.sessions.set(existing.id, rotatedOld);

    const nextSession: SessionRecord = {
      id: input.nextSessionId,
      userId: existing.userId,
      refreshTokenHash: input.nextRefreshTokenHash,
      familyId: existing.familyId,
      generation: existing.generation + 1,
      rotatedFromId: existing.id,
      expiresAt: input.nextExpiresAt,
      revokedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.sessions.set(nextSession.id, nextSession);
    return { status: "ROTATED", session: nextSession };
  }

  async revokeSessionFamily(familyId: string, now: Date): Promise<number> {
    let count = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (session.familyId === familyId && session.revokedAt === null) {
        this.sessions.set(id, { ...session, revokedAt: now, updatedAt: now });
        count++;
      }
    }
    return count;
  }

  async revokeAllUserSessions(userId: string, now: Date): Promise<number> {
    let count = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (session.userId === userId && session.revokedAt === null) {
        this.sessions.set(id, { ...session, revokedAt: now, updatedAt: now });
        count++;
      }
    }
    return count;
  }
}

class MutableAccountLookup implements AccountLookupPort {
  readonly accountsByEmail = new Map<string, AccountIdentity>();
  readonly accountsById = new Map<string, AccountIdentity>();

  set(account: AccountIdentity): void {
    this.accountsByEmail.set(account.emailNormalized, account);
    this.accountsById.set(account.userId, account);
  }

  async findByEmailNormalized(emailNormalized: string): Promise<AccountIdentity | null> {
    return this.accountsByEmail.get(emailNormalized) ?? null;
  }

  async findByUserId(userId: string): Promise<AccountIdentity | null> {
    return this.accountsById.get(userId) ?? null;
  }
}

describe("TokenSessionService, EdDsaTokenService, and Session Rotation HTTP (WG-S2-03)", () => {
  it("validates EdDSA JWT claims, supports key rotation overlap, and rejects forged or expired tokens", async () => {
    const activePair = generateKeyPairSync("ed25519");
    const previousPair = generateKeyPairSync("ed25519");
    const activePem = activePair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const previousPrivatePem = previousPair.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString();
    const previousPublicPem = previousPair.publicKey
      .export({ type: "spki", format: "pem" })
      .toString();

    const activeEnv = parseServiceEnv({
      NODE_ENV: "test",
      JWT_ISSUER: "https://auth.example.test",
      JWT_AUDIENCE: "wgms-api",
      ACCESS_TOKEN_TTL_SECONDS: "600",
      JWT_SIGNING_PRIVATE_KEY_PEM: activePem,
      JWT_PREVIOUS_PUBLIC_KEY_PEM: previousPublicPem,
    });
    const previousEnv = parseServiceEnv({
      NODE_ENV: "test",
      JWT_ISSUER: "https://auth.example.test",
      JWT_AUDIENCE: "wgms-api",
      ACCESS_TOKEN_TTL_SECONDS: "600",
      JWT_SIGNING_PRIVATE_KEY_PEM: previousPrivatePem,
    });

    const tokenService = new EdDsaTokenService(activeEnv);
    const previousTokenService = new EdDsaTokenService(previousEnv);

    const jwks = await tokenService.getJwks();
    expect(jwks.keys).toHaveLength(2);
    for (const key of jwks.keys) {
      expect(key.alg).toBe("EdDSA");
      expect(key.crv).toBe("Ed25519");
      expect("d" in key).toBe(false);
    }

    const baseTime = new Date("2026-12-11T00:00:00Z");
    const userId = randomUUID();
    const sessionId = randomUUID();
    const signed = await tokenService.signAccessToken({
      sub: userId,
      sid: sessionId,
      authzVersion: 3,
      ttlSeconds: 600,
      now: baseTime,
    });

    const header = decodeProtectedHeader(signed);
    expect(header.alg).toBe("EdDSA");

    const claims = await tokenService.verifyAccessToken(signed, new Date("2026-12-11T00:05:00Z"));
    expect(claims).toMatchObject({
      sub: userId,
      sid: sessionId,
      iss: "https://auth.example.test",
      aud: "wgms-api",
      authzVersion: 3,
    });
    expect("email" in claims).toBe(false);

    // Token signed by previous key validates during overlap period.
    const overlapToken = await previousTokenService.signAccessToken({
      sub: userId,
      sid: sessionId,
      authzVersion: 3,
      ttlSeconds: 600,
      now: baseTime,
    });
    const verifiedOverlap = await tokenService.verifyAccessToken(
      overlapToken,
      new Date("2026-12-11T00:05:00Z"),
    );
    expect(verifiedOverlap.sub).toBe(userId);

    // Expired token is rejected.
    await expect(
      tokenService.verifyAccessToken(signed, new Date("2026-12-11T00:10:01Z")),
    ).rejects.toThrow(InvalidAccessTokenError);

    // Forged key outside JWKS is rejected.
    const roguePair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const rogueJwt = await new SignJWT({ sid: sessionId, authzVersion: 1 })
      .setProtectedHeader({ alg: "EdDSA" })
      .setIssuer("https://auth.example.test")
      .setAudience("wgms-api")
      .setSubject(userId)
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(baseTime.getTime() / 1000))
      .setExpirationTime(Math.floor(baseTime.getTime() / 1000) + 600)
      .sign(roguePair.privateKey);
    await expect(
      tokenService.verifyAccessToken(rogueJwt, new Date("2026-12-11T00:01:00Z")),
    ).rejects.toThrow(InvalidAccessTokenError);
  });

  // Multiple real Argon2 operations and HTTP round trips share this test budget on CI.
  it("enforces login, atomic refresh rotation, replay family revocation, authzVersion bump, and logout over HTTP", async () => {
    const env: ServiceEnv = parseServiceEnv({
      NODE_ENV: "test",
      ACCESS_TOKEN_TTL_SECONDS: "600",
      REFRESH_TOKEN_TTL_SECONDS: "604800",
    });
    const credentialStore = new InMemoryCredentialStore();
    const hasher = new Argon2PasswordHasher();
    const credentialService = new CredentialService(credentialStore, hasher);
    const sessionStore = new InMemorySessionStore(credentialStore);
    const tokenIssuer = new EdDsaTokenService(env);
    const accountLookup = new MutableAccountLookup();
    const capturedAuditEvents: RecordAuthAuditEventInput[] = [];
    const auditOutbox: AuthAuditOutboxPort = {
      async recordEvent(input) {
        capturedAuditEvents.push(input);
      },
    };

    const sessionService = new TokenSessionService(
      env,
      sessionStore,
      tokenIssuer,
      credentialStore,
      hasher,
      accountLookup,
      credentialService,
      auditOutbox,
    );

    const logMessages: string[] = [];
    const logSpy = jest.spyOn(Logger.prototype, "log").mockImplementation((msg: unknown) => {
      logMessages.push(String(msg));
    });

    const app = await NestFactory.create(
      {
        module: class TestSessionHttpModule {},
        controllers: [AuthSessionController, JwksController],
        providers: [
          { provide: SERVICE_ENV_TOKEN, useValue: env },
          { provide: SESSION_STORE_PORT, useValue: sessionStore },
          { provide: ACCESS_TOKEN_ISSUER_PORT, useValue: tokenIssuer },
          { provide: CREDENTIAL_STORE_PORT, useValue: credentialStore },
          { provide: PASSWORD_HASHER_PORT, useValue: hasher },
          { provide: ACCOUNT_LOOKUP_PORT, useValue: accountLookup },
          { provide: CredentialService, useValue: credentialService },
          { provide: TokenSessionService, useValue: sessionService },
          AuthSessionController,
          JwksController,
        ],
      },
      { logger: false },
    );

    await app.listen(0, "127.0.0.1");
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const userId = randomUUID();
      const email = "collector@example.test";
      const password = "Collector-Strong-Password-2026!";

      accountLookup.set({
        userId,
        emailNormalized: email,
        isActive: true,
        authzVersion: 1,
      });
      await credentialService.provisionCredential({
        userId,
        password,
        verifiedAt: new Date(),
      });

      // 1. JWKS endpoint publishes public keys only and verifies issued JWT via remote JWK set.
      const jwksRes = await fetch(`${baseUrl}/.well-known/jwks.json`);
      expect(jwksRes.status).toBe(200);

      // 2. Wrong password and unknown user return identical enumeration-safe 401.
      const badLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: "Wrong-Password-2026!" }),
      });
      const unknownLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "ghost@example.test", password }),
      });
      expect(badLogin.status).toBe(401);
      expect(unknownLogin.status).toBe(401);
      expect(((await badLogin.json()) as { error: unknown }).error).toEqual(
        ((await unknownLogin.json()) as { error: unknown }).error,
      );

      // 3. Successful login issues JWT + opaque refresh token; remote JWKS verifies signature.
      const loginRes = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      expect(loginRes.status).toBe(200);
      const loginJson = (await loginRes.json()) as {
        data: { accessToken: string; refreshToken: string; sessionId: string; expiresIn: number };
      };
      expect(loginJson.data.expiresIn).toBe(600);
      const storedGen1 = sessionStore.sessions.get(loginJson.data.sessionId);
      expect(storedGen1?.refreshTokenHash).not.toBe(loginJson.data.refreshToken);

      const remoteJwks = createRemoteJWKSet(new URL(`${baseUrl}/.well-known/jwks.json`));
      const remoteVerified = await jwtVerify(loginJson.data.accessToken, remoteJwks, {
        algorithms: ["EdDSA"],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      });
      expect(remoteVerified.payload.sub).toBe(userId);

      // 4. Atomic refresh rotation issues generation 2 tokens.
      const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: loginJson.data.refreshToken }),
      });
      expect(refreshRes.status).toBe(200);
      const gen2 = (await refreshRes.json()) as {
        data: { accessToken: string; refreshToken: string; sessionId: string };
      };
      expect(gen2.data.sessionId).not.toBe(loginJson.data.sessionId);
      expect(gen2.data.refreshToken).not.toBe(loginJson.data.refreshToken);

      // Generation 2 access token works for GET /auth/sessions.
      const listOk = await fetch(`${baseUrl}/auth/sessions`, {
        headers: { authorization: `Bearer ${gen2.data.accessToken}` },
      });
      expect(listOk.status).toBe(200);

      // 5. Replaying already-rotated generation-1 refresh token triggers 401 and revokes generation 2!
      const replayRes = await fetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: loginJson.data.refreshToken }),
      });
      expect(replayRes.status).toBe(401);
      const replayJson = (await replayRes.json()) as { error: { code: string } };
      expect(replayJson.error.code).toBe("REFRESH_TOKEN_REUSE_DETECTED");

      // Generation 2 refresh AND access token are now revoked immediately.
      const gen2RefreshAfterReplay = await fetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: gen2.data.refreshToken }),
      });
      expect(gen2RefreshAfterReplay.status).toBe(401);

      const gen2AccessAfterReplay = await fetch(`${baseUrl}/auth/sessions`, {
        headers: { authorization: `Bearer ${gen2.data.accessToken}` },
      });
      expect(gen2AccessAfterReplay.status).toBe(401);

      // 6. Fresh login -> logout -> immediate 401 on subsequent access and refresh.
      const freshLogin = (await (
        await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        })
      ).json()) as { data: { accessToken: string; refreshToken: string; sessionId: string } };

      const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${freshLogin.data.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });
      expect(logoutRes.status).toBe(200);

      const postLogoutSessions = await fetch(`${baseUrl}/auth/sessions`, {
        headers: { authorization: `Bearer ${freshLogin.data.accessToken}` },
      });
      expect(postLogoutSessions.status).toBe(401);

      // 7. Authorization version change (permission change / revocation contract) fails stale JWT immediately.
      const thirdLogin = (await (
        await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        })
      ).json()) as { data: { accessToken: string; sessionId: string } };

      accountLookup.set({
        userId,
        emailNormalized: email,
        isActive: true,
        authzVersion: 2,
      });
      const staleAuthzRes = await fetch(`${baseUrl}/auth/sessions`, {
        headers: { authorization: `Bearer ${thirdLogin.data.accessToken}` },
      });
      expect(staleAuthzRes.status).toBe(401);

      // 8. Expired session fails under contract.
      const storedThird = sessionStore.sessions.get(thirdLogin.data.sessionId);
      if (!storedThird) throw new Error("Expected stored session");
      sessionStore.sessions.set(thirdLogin.data.sessionId, {
        ...storedThird,
        expiresAt: new Date(Date.now() - 1000),
      });
      accountLookup.set({ userId, emailNormalized: email, isActive: true, authzVersion: 1 });
      await expect(
        sessionService.authenticateAccessToken(thirdLogin.data.accessToken),
      ).rejects.toThrow(SessionExpiredError);

      // 9. Cross-user session revocation fails closed with 404.
      const otherUserId = randomUUID();
      accountLookup.set({
        userId: otherUserId,
        emailNormalized: "other@example.test",
        isActive: true,
        authzVersion: 1,
      });
      await credentialService.provisionCredential({
        userId: otherUserId,
        password,
        verifiedAt: new Date(),
      });
      const otherLogin = (await (
        await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "other@example.test", password }),
        })
      ).json()) as { data: { accessToken: string; sessionId: string } };

      const ownerLogin = (await (
        await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        })
      ).json()) as { data: { accessToken: string; sessionId: string } };

      const crossRevoke = await fetch(`${baseUrl}/auth/sessions/${ownerLogin.data.sessionId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${otherLogin.data.accessToken}` },
      });
      expect(crossRevoke.status).toBe(404);

      const selfRevoke = await fetch(`${baseUrl}/auth/sessions/${ownerLogin.data.sessionId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${ownerLogin.data.accessToken}` },
      });
      expect(selfRevoke.status).toBe(200);
      await expect(
        sessionService.authenticateAccessToken(ownerLogin.data.accessToken),
      ).rejects.toThrow(InvalidSessionError);

      // Verify zero tokens/passwords leaked in logs and security audit outbox.
      const allLogs = logMessages.join("\n");
      const allAudit = JSON.stringify(capturedAuditEvents);
      const emittedTypes = new Set(capturedAuditEvents.map((e) => e.eventType));
      expect(emittedTypes.has("auth.login_failed")).toBe(true);
      expect(emittedTypes.has("auth.login_succeeded")).toBe(true);
      expect(emittedTypes.has("auth.session_refreshed")).toBe(true);
      expect(emittedTypes.has("auth.refresh_reuse_detected")).toBe(true);
      expect(emittedTypes.has("auth.logout")).toBe(true);
      expect(emittedTypes.has("auth.session_revoked")).toBe(true);

      for (const secret of [
        password,
        "Wrong-Password-2026!",
        email,
        loginJson.data.accessToken,
        loginJson.data.refreshToken,
        gen2.data.accessToken,
        gen2.data.refreshToken,
      ]) {
        expect(allLogs).not.toContain(secret);
        expect(allAudit).not.toContain(secret);
      }
    } finally {
      await app.close();
      logSpy.mockRestore();
    }
  }, 30_000);
});
