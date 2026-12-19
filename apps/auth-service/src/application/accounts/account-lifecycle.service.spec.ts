import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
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
  AUTH_MAIL_ADAPTER_PORT,
  type AuthMailAdapterPort,
  AuthMailDeliveryError,
  type AuthMailReceipt,
  type SendAuthMailInput,
} from "../../domain/mail/auth-mail-adapter.port.js";
import {
  ACCOUNT_LOOKUP_PORT,
  ACTION_TOKEN_STORE_PORT,
  type AccountLookupPort,
  type ActionTokenStorePort,
  type ConsumeActionTokenInput,
  type IssueActionTokenInput,
} from "../../domain/tokens/action-token-store.port.js";
import {
  type AccountIdentity,
  type ActionTokenPurpose,
  type ActionTokenRecord,
  InvalidOrExpiredActionTokenError,
} from "../../domain/tokens/action-token.entity.js";
import { Argon2PasswordHasher } from "../../infrastructure/credentials/argon2-password.hasher.js";
import { AuthAccountController } from "../../infrastructure/http/auth-account.controller.js";
import { ResendAuthMailAdapter } from "../../infrastructure/mail/resend-auth-mail.adapter.js";
import { SyntheticAuthMailAdapter } from "../../infrastructure/mail/synthetic-auth-mail.adapter.js";
import { CredentialService } from "../credentials/credential.service.js";
import { AccountLifecycleService } from "./account-lifecycle.service.js";

class InMemoryCredentialStore implements CredentialStorePort {
  readonly records = new Map<string, CredentialRecord>();

  async findByUserId(userId: string): Promise<CredentialRecord | null> {
    return this.records.get(userId) ?? null;
  }

  async create(input: CreateCredentialRecordInput): Promise<CredentialRecord> {
    if (this.records.has(input.userId)) {
      throw new CredentialAlreadyExistsError(input.userId);
    }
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
    const updated: CredentialRecord = {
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
    const updated: CredentialRecord = {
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
    const updated: CredentialRecord = {
      ...existing,
      disabledAt: input.disabledAt,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }
}

class InMemoryActionTokenStore implements ActionTokenStorePort {
  readonly tokens = new Map<string, ActionTokenRecord>();

  async replaceActiveToken(input: IssueActionTokenInput): Promise<ActionTokenRecord> {
    for (const [id, existing] of this.tokens.entries()) {
      if (
        existing.userId === input.userId &&
        existing.purpose === input.purpose &&
        existing.consumedAt === null
      ) {
        this.tokens.set(id, { ...existing, consumedAt: input.now });
      }
    }
    const record: ActionTokenRecord = {
      id: randomUUID(),
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      consumedAt: null,
      createdAt: input.now,
    };
    this.tokens.set(record.id, record);
    return record;
  }

  async consumeValidToken(input: ConsumeActionTokenInput): Promise<ActionTokenRecord | null> {
    for (const [id, record] of this.tokens.entries()) {
      if (
        record.tokenHash === input.tokenHash &&
        record.purpose === input.purpose &&
        record.consumedAt === null &&
        record.expiresAt > input.now
      ) {
        const consumed: ActionTokenRecord = { ...record, consumedAt: input.now };
        this.tokens.set(id, consumed);
        return consumed;
      }
    }
    return null;
  }

  async revokeActiveTokensForUser(
    userId: string,
    purpose: ActionTokenPurpose,
    now: Date,
  ): Promise<number> {
    let count = 0;
    for (const [id, existing] of this.tokens.entries()) {
      if (
        existing.userId === userId &&
        existing.purpose === purpose &&
        existing.consumedAt === null
      ) {
        this.tokens.set(id, { ...existing, consumedAt: now });
        count++;
      }
    }
    return count;
  }
}

class CapturingMailAdapter implements AuthMailAdapterPort {
  readonly captured: Array<{ purpose: ActionTokenPurpose; input: SendAuthMailInput }> = [];
  shouldFail = false;

  constructor(private readonly delegate: SyntheticAuthMailAdapter) {}

  async sendVerificationEmail(input: SendAuthMailInput): Promise<AuthMailReceipt> {
    if (this.shouldFail) throw new AuthMailDeliveryError();
    this.captured.push({ purpose: "EMAIL_VERIFICATION", input });
    return this.delegate.sendVerificationEmail(input);
  }

  async sendPasswordResetEmail(input: SendAuthMailInput): Promise<AuthMailReceipt> {
    if (this.shouldFail) throw new AuthMailDeliveryError();
    this.captured.push({ purpose: "PASSWORD_RESET", input });
    return this.delegate.sendPasswordResetEmail(input);
  }

  async sendInviteActivationEmail(input: SendAuthMailInput): Promise<AuthMailReceipt> {
    if (this.shouldFail) throw new AuthMailDeliveryError();
    this.captured.push({ purpose: "INVITE_ACTIVATION", input });
    return this.delegate.sendInviteActivationEmail(input);
  }
}

class InMemoryAccountLookup implements AccountLookupPort {
  readonly accounts = new Map<string, AccountIdentity>();

  async findByEmailNormalized(emailNormalized: string): Promise<AccountIdentity | null> {
    return this.accounts.get(emailNormalized) ?? null;
  }
}

function extractCapturedToken(adapter: CapturingMailAdapter, index: number): string {
  const entry = adapter.captured[index];
  if (!entry) throw new Error(`Missing captured mail at index ${index}`);
  const token = new URL(entry.input.actionUrl).searchParams.get("token");
  if (!token) throw new Error("Missing token parameter in dispatched URL");
  return token;
}

function firstTokenRecord(store: InMemoryActionTokenStore): ActionTokenRecord {
  const first = store.tokens.values().next().value;
  if (!first) throw new Error("Expected at least one token record");
  return first;
}

describe("AccountLifecycleService, ActionTokens, and Mail Adapters (WG-S2-02)", () => {
  it("tests ResendAuthMailAdapter against a local HTTP server before live provider calls", async () => {
    const receivedRequests: Array<{ authHeader: string; body: Record<string, unknown> }> = [];
    let forceFailure = false;

    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        if (forceFailure) {
          res.statusCode = 429;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ message: "rate limited" }));
          return;
        }
        receivedRequests.push({
          authHeader: String(req.headers.authorization ?? ""),
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>,
        });
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id: "resend-msg-123" }));
      });
    });

    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    const address = server.address() as AddressInfo;

    try {
      const secretKey = "re_test_fake_key_not_a_real_secret";
      const env = parseServiceEnv({
        NODE_ENV: "test",
        MAIL_PROVIDER: "resend",
        RESEND_API_KEY: secretKey,
        EMAIL_FROM: "no-reply@example.test",
        RESEND_API_BASE_URL: `http://127.0.0.1:${address.port}`,
      });
      const adapter = new ResendAuthMailAdapter(env);
      const actionUrl = "https://wgms.example.test/reset-password?token=raw-secret-token-value";
      const recipientEmail = "staff@example.test";

      const receipt = await adapter.sendPasswordResetEmail({
        recipientEmail,
        actionUrl,
        expiresInMinutes: 15,
        correlationId: randomUUID(),
      });

      expect(receipt).toEqual({
        provider: "resend",
        accepted: true,
        messageId: "resend-msg-123",
      });
      expect(receivedRequests).toHaveLength(1);
      expect(receivedRequests[0]?.authHeader).toBe(`Bearer ${secretKey}`);
      expect(receivedRequests[0]?.body).toMatchObject({
        from: "no-reply@example.test",
        to: [recipientEmail],
        subject: "Reset your WGMS password",
      });
      expect(String(receivedRequests[0]?.body.text)).toContain(actionUrl);

      forceFailure = true;
      let caughtMessage = "";
      try {
        await adapter.sendVerificationEmail({
          recipientEmail,
          actionUrl,
          expiresInMinutes: 30,
          correlationId: randomUUID(),
        });
      } catch (error) {
        expect(error).toBeInstanceOf(AuthMailDeliveryError);
        caughtMessage = error instanceof Error ? error.message : "";
      }
      expect(caughtMessage).not.toContain(secretKey);
      expect(caughtMessage).not.toContain("raw-secret-token-value");
      expect(caughtMessage).not.toContain(recipientEmail);
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });

  // Multiple real Argon2 operations and HTTP round trips share this test budget on CI.
  it("enforces admin/invite registration, single-use expiring tokens, and enumeration-safe reset HTTP flows", async () => {
    const env: ServiceEnv = parseServiceEnv({
      NODE_ENV: "test",
      AUTH_PUBLIC_ORIGIN: "https://app.example.test",
      EMAIL_VERIFICATION_TTL_SECONDS: "1800",
      INVITE_TOKEN_TTL_SECONDS: "3600",
      PASSWORD_RESET_TTL_SECONDS: "900",
    });

    const credentialStore = new InMemoryCredentialStore();
    const hasher = new Argon2PasswordHasher();
    const credentialService = new CredentialService(credentialStore, hasher);
    const tokenStore = new InMemoryActionTokenStore();
    const syntheticAdapter = new SyntheticAuthMailAdapter();
    const mailAdapter = new CapturingMailAdapter(syntheticAdapter);
    const accountLookup = new InMemoryAccountLookup();

    const lifecycleService = new AccountLifecycleService(
      env,
      tokenStore,
      credentialStore,
      mailAdapter,
      accountLookup,
      credentialService,
    );

    const logMessages: string[] = [];
    const logSpy = jest.spyOn(Logger.prototype, "log").mockImplementation((msg: unknown) => {
      logMessages.push(String(msg));
    });

    const controller = new AuthAccountController(lifecycleService);
    const app = await NestFactory.create(
      {
        module: class TestAuthHttpModule {},
        controllers: [AuthAccountController],
        providers: [
          { provide: SERVICE_ENV_TOKEN, useValue: env },
          { provide: CREDENTIAL_STORE_PORT, useValue: credentialStore },
          { provide: PASSWORD_HASHER_PORT, useValue: hasher },
          { provide: ACTION_TOKEN_STORE_PORT, useValue: tokenStore },
          { provide: AUTH_MAIL_ADAPTER_PORT, useValue: mailAdapter },
          { provide: ACCOUNT_LOOKUP_PORT, useValue: accountLookup },
          { provide: CredentialService, useValue: credentialService },
          { provide: AccountLifecycleService, useValue: lifecycleService },
          { provide: AuthAccountController, useFactory: () => controller },
        ],
      },
      { logger: false },
    );

    await app.listen(0, "127.0.0.1");
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. D03: public signup rejected fail-closed with 403.
      const registerRes = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "intruder@example.test", password: "ValidPassword123!" }),
      });
      expect(registerRes.status).toBe(403);
      const registerJson = (await registerRes.json()) as { error: { code: string } };
      expect(registerJson.error.code).toBe("FORBIDDEN");

      // 2. Invite activation issues hashed single-use token and sets verified Argon2id credential.
      const invitedUserId = randomUUID();
      const invitedEmail = "owner@example.test";
      accountLookup.accounts.set(invitedEmail, {
        userId: invitedUserId,
        emailNormalized: invitedEmail,
        isActive: true,
      });

      const initialPassword = "Owner-Initial-Password-2026!";
      await lifecycleService.issueInviteActivation({
        userId: invitedUserId,
        recipientEmail: invitedEmail,
      });
      const inviteToken = extractCapturedToken(mailAdapter, 0);
      const storedInviteRow = firstTokenRecord(tokenStore);
      expect(storedInviteRow.tokenHash).not.toBe(inviteToken);
      expect(storedInviteRow.tokenHash).toMatch(/^[0-9a-f]{64}$/);

      const activated = await lifecycleService.completeInviteActivation({
        token: inviteToken,
        newPassword: initialPassword,
      });
      expect(activated.userId).toBe(invitedUserId);
      expect(activated.isVerified).toBe(true);

      // Replaying consumed invite token fails cleanly.
      await expect(
        lifecycleService.completeInviteActivation({
          token: inviteToken,
          newPassword: "Another-Password-2026!",
        }),
      ).rejects.toThrow(InvalidOrExpiredActionTokenError);

      // 3. Verification token replacement & concurrent single-use verification via HTTP.
      await lifecycleService.issueEmailVerification({
        userId: invitedUserId,
        recipientEmail: invitedEmail,
      });
      const staleVerificationToken = extractCapturedToken(mailAdapter, 1);

      await lifecycleService.issueEmailVerification({
        userId: invitedUserId,
        recipientEmail: invitedEmail,
      });
      const latestVerificationToken = extractCapturedToken(mailAdapter, 2);

      const staleVerifyRes = await fetch(`${baseUrl}/auth/verify-email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: staleVerificationToken }),
      });
      expect(staleVerifyRes.status).toBe(400);

      const [firstVerify, secondVerify] = await Promise.all([
        fetch(`${baseUrl}/auth/verify-email`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: latestVerificationToken }),
        }),
        fetch(`${baseUrl}/auth/verify-email`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: latestVerificationToken }),
        }),
      ]);
      const verifyStatuses = [firstVerify.status, secondVerify.status].sort((a, b) => a - b);
      expect(verifyStatuses).toEqual([200, 400]);

      // 4. Forgot-password returns identical enumeration-safe 202 response for unknown vs known email.
      const unknownForgot = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "nobody@example.test" }),
      });
      const knownForgot = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "  OWNER@EXAMPLE.TEST " }),
      });
      expect(unknownForgot.status).toBe(202);
      expect(knownForgot.status).toBe(202);
      const unknownForgotBody = (await unknownForgot.json()) as { data: unknown };
      const knownForgotBody = (await knownForgot.json()) as { data: unknown };
      expect(unknownForgotBody.data).toEqual(knownForgotBody.data);

      // Unknown email dispatched nothing; known active account received 1 password reset token.
      expect(mailAdapter.captured).toHaveLength(4);
      const resetToken = extractCapturedToken(mailAdapter, 3);

      // Submitting a reset with weak password fails 422 and preserves token usability.
      const weakResetRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword: "short" }),
      });
      expect(weakResetRes.status).toBe(422);

      const newPassword = "Owner-Reset-Password-2027!";
      const okResetRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      expect(okResetRes.status).toBe(200);

      // Token cannot be replayed after password reset.
      const replayResetRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: resetToken, newPassword: "Another-Password-2028!" }),
      });
      expect(replayResetRes.status).toBe(400);

      expect(
        await credentialService.verifyPassword({
          userId: invitedUserId,
          password: initialPassword,
        }),
      ).toEqual({ authenticated: false, reason: "INVALID_CREDENTIALS" });
      expect(
        await credentialService.verifyPassword({ userId: invitedUserId, password: newPassword }),
      ).toMatchObject({ authenticated: true });

      // 5. Expired reset token returns identical 400 error as forged token.
      await lifecycleService.requestPasswordReset({ email: invitedEmail });
      const expiringToken = extractCapturedToken(mailAdapter, 4);
      for (const [id, rec] of tokenStore.tokens.entries()) {
        if (rec.purpose === "PASSWORD_RESET" && rec.consumedAt === null) {
          tokenStore.tokens.set(id, { ...rec, expiresAt: new Date(Date.now() - 1000) });
        }
      }
      const expiredRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: expiringToken, newPassword: "Next-Password-2029!" }),
      });
      const forgedRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: "completely-unknown-token-value-123456",
          newPassword: "Next-Password-2029!",
        }),
      });
      expect(expiredRes.status).toBe(400);
      expect(forgedRes.status).toBe(400);
      expect(((await expiredRes.json()) as { error: unknown }).error).toEqual(
        ((await forgedRes.json()) as { error: unknown }).error,
      );

      // 6. Mail delivery failure revokes unconsumed reset token without changing HTTP behavior.
      mailAdapter.shouldFail = true;
      const failSafeRes = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: invitedEmail }),
      });
      expect(failSafeRes.status).toBe(202);
      const activeResetTokens = Array.from(tokenStore.tokens.values()).filter(
        (t) => t.purpose === "PASSWORD_RESET" && t.consumedAt === null,
      );
      expect(activeResetTokens).toHaveLength(0);

      // 7. Synthetic adapter & logs retain zero raw tokens, emails, or passwords.
      const serializedLogs = logMessages.join("\n");
      const syntheticSerialized = JSON.stringify(syntheticAdapter.getRecentDispatches());
      for (const secret of [
        inviteToken,
        staleVerificationToken,
        latestVerificationToken,
        resetToken,
        expiringToken,
        invitedEmail,
        initialPassword,
        newPassword,
      ]) {
        expect(serializedLogs).not.toContain(secret);
        expect(syntheticSerialized).not.toContain(secret);
      }
    } finally {
      await app.close();
      logSpy.mockRestore();
    }
  }, 30_000);
});
