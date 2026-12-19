import { createHash, randomUUID } from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { z } from "zod";
import type { Notification, DeliveryAttempt } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Inbox, templates, permittedKinds } from "./inbox.js";
import { reconcile } from "./webhook.js";

type Outcome = { providerId: string } | { error: string; retry: boolean; wait?: number };
const user = z.object({ id: z.uuid(), emailNormalized: z.email(), status: z.literal("ACTIVE") });
const retryDelays = [60000, 300000, 900000, 3600000, 14400000];
export function nextRetry(attempt: number, now: Date, wait = 0) {
  const delay = retryDelays[attempt - 1];
  return delay === undefined ? null : new Date(now.getTime() + Math.max(delay, wait));
}

export async function sendResend(
  apiKey: string,
  key: string,
  payload: string,
  transport: typeof fetch = fetch,
): Promise<Outcome> {
  try {
    const res = await transport("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "wgms-notification/1.0",
        authorization: "Bearer " + apiKey,
        "Idempotency-Key": "notification/" + key,
      },
      body: payload,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const id = z.object({ id: z.uuid().toLowerCase() }).safeParse(await res.json()).data?.id;
      return id ? { providerId: id } : { error: "INVALID_RESPONSE", retry: true };
    }
    const conflict =
      res.status === 409 &&
      (await res.json().catch(() => null))?.name === "concurrent_idempotent_requests";
    const seconds = Number(res.headers.get("retry-after"));
    return {
      error: "HTTP_" + res.status,
      retry: conflict || res.status === 408 || res.status === 429 || res.status >= 500,
      wait: Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86400) * 1000 : 0,
    };
  } catch {
    return { error: "PROVIDER_UNAVAILABLE", retry: true };
  }
}

@Injectable()
export class DeliveryWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
  ) {}
  onModuleInit() {
    if (this.env.NOTIFICATION_EMAIL_ENABLED !== "true") return;
    this.timer = setInterval(() => {
      if (!this.active)
        this.active = this.runOne()
          .catch(() => {
            Logger.warn("Notification delivery poll failed");
          })
          .finally(() => {
            this.active = undefined;
          });
    }, 1000);
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.active;
  }

  // Only trusted producers schedule an existing notification. No HTTP send route.
  async schedule(notificationId: string, db: Pick<Inbox["db"], "deliveryAttempt"> = this.inbox.db) {
    return db.deliveryAttempt.createMany({
      data: [{ notificationId, attemptNo: 1, status: "QUEUED", nextAttemptAt: new Date() }],
      skipDuplicates: true,
    });
  }

  private async dispatch(
    job: DeliveryAttempt,
    notification: Notification,
    transport: typeof fetch,
  ): Promise<Outcome> {
    const {
      USER_SERVICE_ORIGIN: userServiceOrigin,
      INTERNAL_SERVICE_TOKEN: internalServiceToken,
      RESEND_API_KEY: key,
      EMAIL_FROM: from,
    } = this.env;
    if (!userServiceOrigin || !internalServiceToken || !key || !from)
      return { error: "NOT_CONFIGURED", retry: false };
    const { userId, eventId, template, id } = notification;
    const correlationId = randomUUID();
    const blocked = { error: "RECIPIENT_UNAVAILABLE", retry: false };
    const settings = await this.inbox.db.notificationPreference.findUnique({
      where: { userId_channel_kind: { userId, channel: "EMAIL", kind: template } },
    });
    if (!settings?.enabled) return { error: "EMAIL_DISABLED", retry: false };
    const access = await fetchAuthoritativePermissions({
      userServiceOrigin,
      internalServiceToken,
      userId,
      eventId: eventId ?? undefined,
      correlationId,
    });
    if (
      !access?.isActive ||
      access.userId !== userId ||
      (eventId &&
        (!access.hasEventAccess || !permittedKinds(access.eventPermissions).includes(template)))
    )
      return blocked;
    const profile = await fetch(new URL("/me", userServiceOrigin), {
      headers: {
        authorization: "Bearer " + internalServiceToken,
        "x-actor-id": userId,
        "x-correlation-id": correlationId,
      },
      signal: AbortSignal.timeout(2500),
      redirect: "error",
      cache: "no-store",
    });
    if (!profile.ok)
      return {
        error: "PROFILE_UNAVAILABLE",
        retry: profile.status >= 500 || profile.status === 429,
      };
    const recipient = user.safeParse((await profile.json()).data).data;
    if (!recipient || recipient.id !== userId) return blocked;
    const payload = JSON.stringify({
      from,
      to: [recipient.emailNormalized],
      subject: "WGMS notification",
      text: templates[template][0] + ". Sign in to WGMS to review your notifications.",
    });
    const payloadHash = createHash("sha256").update(payload).digest("hex");
    if (job.payloadHash && job.payloadHash !== payloadHash)
      return { error: "MESSAGE_CHANGED", retry: false };
    const pinned = await this.inbox.db.deliveryAttempt.updateMany({
      where: { id: job.id, status: "PROCESSING" },
      data: { payloadHash },
    });
    if (!pinned.count) return { error: "LEASE_LOST", retry: false };
    return sendResend(key, id, payload, transport);
  }

  async runOne(transport: typeof fetch = fetch) {
    if (this.env.NOTIFICATION_EMAIL_ENABLED !== "true") return;
    const now = new Date(),
      db = this.inbox.db;
    const job = await db.deliveryAttempt.findFirst({
      where: {
        OR: [
          { status: "QUEUED", nextAttemptAt: { lte: now } },
          { status: "PROCESSING", leaseUntil: { lte: now } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { notification: true },
    });
    if (!job) return;
    if (job.status === "PROCESSING") {
      await this.finish(job, { error: "WORKER_INTERRUPTED", retry: true });
      return;
    }
    const claimed = await db.deliveryAttempt.updateMany({
      where: { id: job.id, status: "QUEUED" },
      data: {
        status: "PROCESSING",
        leaseUntil: new Date(now.getTime() + 30000),
        nextAttemptAt: null,
      },
    });
    if (!claimed.count) return;
    const first = await db.deliveryAttempt.findUniqueOrThrow({
      where: { notificationId_attemptNo: { notificationId: job.notificationId, attemptNo: 1 } },
    });
    if (job.attemptNo > 1 && now.getTime() - first.createdAt.getTime() >= 23 * 3600000) {
      await this.finish(job, { error: "RETRY_WINDOW_CLOSED", retry: false });
      return;
    }
    const outcome = await this.dispatch(job, job.notification, transport).catch(() => ({
      error: "DEPENDENCY_UNAVAILABLE",
      retry: true,
    }));
    await this.finish(job, outcome);
  }

  private async finish(job: DeliveryAttempt, outcome: Outcome) {
    const { id, notificationId, attemptNo } = job;
    await this.inbox.db.$transaction(async (tx) => {
      const next =
        "error" in outcome && outcome.retry ? nextRetry(attemptNo, new Date(), outcome.wait) : null;
      const updated = await tx.deliveryAttempt.updateMany({
        where: { id, status: "PROCESSING" },
        data: {
          leaseUntil: null,
          ...("providerId" in outcome
            ? { status: "ACCEPTED", providerId: outcome.providerId }
            : { status: next ? "RETRY_SCHEDULED" : "FAILED", failureCode: outcome.error }),
        },
      });
      if (!updated.count) return;
      if ("providerId" in outcome) await reconcile(tx, outcome.providerId);
      if (next) {
        const { payloadHash } = await tx.deliveryAttempt.findUniqueOrThrow({ where: { id } });
        await tx.deliveryAttempt.create({
          data: {
            notificationId,
            attemptNo: attemptNo + 1,
            status: "QUEUED",
            payloadHash,
            nextAttemptAt: next,
          },
        });
      }
    });
  }
}
