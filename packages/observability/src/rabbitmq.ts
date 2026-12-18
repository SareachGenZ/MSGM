import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  connect,
  type Channel,
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
  type Message,
  type Options,
  type RecoveringChannelModel,
} from "amqplib";
import { computeOutboxBackoffMs } from "./events.js";
import { redactSensitiveData } from "./redaction.js";

export const WGMS_DOMAIN_EXCHANGE = "wgms.domain.events" as const;
export const WGMS_DOMAIN_DLX = "wgms.domain.dlx" as const;
export const DEFAULT_MAX_CONSUMER_ATTEMPTS = 3;

export interface WireOutboxEvent {
  readonly id: string;
  readonly eventId: string;
  readonly aggregateId: string;
  readonly aggregateVersion: number;
  readonly eventType: string;
  readonly schemaVersion: number;
  readonly eventIdScope: string | null;
  readonly correlationId: string;
  readonly payloadJson: unknown;
  readonly occurredAt: Date;
  readonly attemptCount: number;
}

export interface DomainEventPublisher {
  publish(record: WireOutboxEvent): Promise<void>;
  close(): Promise<void>;
}

export interface OutboxRelayAdapter {
  leasePendingBatch(
    limit: number,
    leaseUntil: Date,
    now: Date,
  ): Promise<readonly WireOutboxEvent[]>;
  markPublished(id: string, publishedAt: Date, leaseUntil: Date): Promise<boolean>;
  markRetryFailed(
    id: string,
    attemptCount: number,
    nextAttemptAt: Date,
    leaseUntil: Date,
  ): Promise<void>;
}

export interface OutboxPrismaClientLike {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  readonly outboxEvent: {
    updateMany(args: {
      where: { id: string; publishedAt: null; leaseUntil: Date };
      data: {
        publishedAt?: Date;
        attemptCount?: number;
        nextAttemptAt?: Date;
        leaseUntil: null;
      };
    }): Promise<{ count: number }>;
  };
}

/**
 * Creates a PostgreSQL FOR UPDATE SKIP LOCKED outbox relay adapter for any owning service Prisma client.
 */
export function createPrismaOutboxRelayAdapter(
  getClient: () => OutboxPrismaClientLike,
): OutboxRelayAdapter {
  return {
    async leasePendingBatch(limit, leaseUntil, now) {
      const client = getClient();
      return client.$queryRaw<WireOutboxEvent[]>`
        WITH candidate AS (
          SELECT "id"
          FROM "OutboxEvent"
          WHERE "publishedAt" IS NULL
            AND "nextAttemptAt" <= ${now}
            AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
          ORDER BY "createdAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvent" AS o
        SET "leaseUntil" = ${leaseUntil}
        FROM candidate
        WHERE o."id" = candidate."id"
        RETURNING o."id", o."eventId", o."aggregateId", o."aggregateVersion", o."eventType",
                  o."schemaVersion", o."eventIdScope", o."correlationId", o."payloadJson",
                  o."occurredAt", o."attemptCount"
      `;
    },
    async markPublished(id, publishedAt, leaseUntil) {
      const result = await getClient().outboxEvent.updateMany({
        where: { id, leaseUntil, publishedAt: null },
        data: { publishedAt, leaseUntil: null },
      });
      return result.count === 1;
    },
    async markRetryFailed(id, attemptCount, nextAttemptAt, leaseUntil) {
      await getClient().outboxEvent.updateMany({
        where: { id, leaseUntil, publishedAt: null },
        data: { attemptCount, nextAttemptAt, leaseUntil: null },
      });
    },
  };
}

/**
 * Ensures the WGMS durable RabbitMQ topic exchange and DLX exist (ADR-003).
 */
export async function assertWgmsBrokerTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(WGMS_DOMAIN_EXCHANGE, "topic", { durable: true });
  await channel.assertExchange(WGMS_DOMAIN_DLX, "direct", { durable: true });
}

async function bindDurableQueue(channel: Channel, queueName: string, keys: readonly string[]) {
  const dead = queueName + ".dlq";
  await channel.assertQueue(dead, { durable: true });
  await channel.bindQueue(dead, WGMS_DOMAIN_DLX, dead);
  await channel.assertQueue(queueName, {
    durable: true,
    arguments: {
      "x-dead-letter-exchange": WGMS_DOMAIN_DLX,
      "x-dead-letter-routing-key": dead,
    },
  });
  for (const key of keys) await channel.bindQueue(queueName, WGMS_DOMAIN_EXCHANGE, key);
}

/**
 * Serializes an OutboxEvent record into the ADR-003 DomainEventEnvelope wire format,
 * redacting any residual secrets before network transit.
 */
export function buildOutboxWireEnvelope(record: WireOutboxEvent): Record<string, unknown> {
  const safePayload =
    record.payloadJson &&
    typeof record.payloadJson === "object" &&
    !Array.isArray(record.payloadJson)
      ? redactSensitiveData(record.payloadJson as Record<string, unknown>)
      : {};
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    schemaVersion: record.schemaVersion,
    aggregateId: record.aggregateId,
    aggregateVersion: record.aggregateVersion,
    eventIdScope: record.eventIdScope,
    occurredAt: record.occurredAt.toISOString(),
    correlationId: record.correlationId,
    payload: safePayload,
  };
}

// A positive confirm can follow basic.return. Correlate by publish attempt,
// since concurrent redeliveries intentionally share the same event ID.
function confirmedSender(channel: ConfirmChannel) {
  const pending = new Map<string, (error?: unknown) => void>();
  channel.on("return", (msg: Message) => {
    const ref = msg.properties.headers?.["x-wgms-send"];
    if (typeof ref === "string") pending.get(ref)?.(new Error("Unroutable domain event"));
  });
  channel.once("close", () => {
    for (const finish of pending.values()) finish(new Error("Channel closed before confirmation"));
  });
  return (exchange: string, key: string, body: Buffer, options: Options.Publish) =>
    new Promise<void>((resolve, reject) => {
      const ref = randomUUID();
      const finish = (error?: unknown) => {
        if (!pending.delete(ref)) return;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve();
      };
      const timeout = setTimeout(() => {
        finish(new Error("Publication confirmation timed out"));
        void channel.close().catch(() => undefined);
      }, 10000);
      pending.set(ref, finish);
      try {
        channel.publish(
          exchange,
          key,
          body,
          {
            ...options,
            persistent: true,
            mandatory: true,
            headers: { ...options.headers, "x-wgms-send": ref },
          },
          finish,
        );
      } catch (error) {
        finish(error);
      }
    });
}

export class RabbitMqDomainPublisher implements DomainEventPublisher {
  private connection: ChannelModel | null = null;
  private send: ReturnType<typeof confirmedSender> | null = null;
  private connectPromise: Promise<ReturnType<typeof confirmedSender>> | null = null;
  private closed = false;

  constructor(
    private readonly brokerUrl: string,
    private readonly binding?: { queueName: string; routingKeys: readonly string[] },
  ) {}

  private async getSender(): Promise<ReturnType<typeof confirmedSender>> {
    if (this.closed) {
      throw new Error("RabbitMQ publisher has been closed");
    }
    if (this.send) {
      return this.send;
    }
    if (!this.connectPromise) {
      this.connectPromise = (async () => {
        const conn = await connect(this.brokerUrl, { timeout: 5000 });
        const reset = () => {
          if (this.connection === conn) {
            this.connection = null;
            this.send = null;
          }
        };
        conn.on("close", reset);
        conn.on("error", reset);
        try {
          const ch = await conn.createConfirmChannel();
          ch.on("error", reset);
          ch.once("close", () => {
            reset();
            void conn.close().catch(() => undefined);
          });
          await assertWgmsBrokerTopology(ch);
          // A confirm alone cannot distinguish a routed message from an unbound topic.
          if (this.binding)
            await bindDurableQueue(ch, this.binding.queueName, this.binding.routingKeys);
          if (this.closed) throw new Error("RabbitMQ publisher closed");
          this.connection = conn;
          this.send = confirmedSender(ch);
          return this.send;
        } catch (error) {
          await conn.close().catch(() => undefined);
          throw error;
        }
      })().finally(() => {
        this.connectPromise = null;
      });
    }
    return this.connectPromise;
  }

  async publish(record: WireOutboxEvent): Promise<void> {
    const send = await this.getSender();
    const body = Buffer.from(JSON.stringify(buildOutboxWireEnvelope(record)), "utf8");
    const routingKey = record.eventType;
    await send(WGMS_DOMAIN_EXCHANGE, routingKey, body, {
      contentType: "application/json",
      messageId: record.eventId,
      correlationId: record.correlationId,
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.connectPromise?.catch(() => undefined);
    const conn = this.connection;
    this.send = null;
    this.connection = null;
    await conn?.close().catch(() => undefined);
  }
}

export interface OutboxRelayOptions {
  readonly batchSize?: number;
  readonly leaseDurationMs?: number;
  readonly pollIntervalMs?: number;
  readonly onError?: (error: unknown) => void;
}

/**
 * Reusable leased outbox relay loop that publishes committed rows via DomainEventPublisher
 * with bounded exponential backoff (ADR-003). Never holds DB transactions across broker I/O.
 */
export class OutboxRelayRunner {
  private readonly batchSize: number;
  private readonly leaseDurationMs: number;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<number> | null = null;
  private stopped = false;

  constructor(
    private readonly adapter: OutboxRelayAdapter,
    private readonly publisher: DomainEventPublisher,
    private readonly options: OutboxRelayOptions = {},
  ) {
    this.batchSize = options.batchSize ?? 25;
    this.leaseDurationMs = options.leaseDurationMs ?? 30_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000;
  }

  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => {
      void this.flushOnce().catch((err) => this.options.onError?.(err));
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  async flushOnce(now: Date = new Date()): Promise<number> {
    if (this.stopped) return 0;
    if (this.flushing) {
      return this.flushing;
    }

    const work = (async () => {
      const leaseUntil = new Date(now.getTime() + this.leaseDurationMs);
      const batch = await this.adapter.leasePendingBatch(this.batchSize, leaseUntil, now);
      let publishedCount = 0;

      for (const record of batch) {
        if (this.stopped) break;
        try {
          await this.publisher.publish(record);
          if (await this.adapter.markPublished(record.id, new Date(), leaseUntil))
            publishedCount += 1;
        } catch {
          const nextAttempt = record.attemptCount + 1;
          const backoff = computeOutboxBackoffMs(nextAttempt);
          const nextAttemptAt = new Date(
            Date.now() + Math.ceil(backoff * (0.8 + Math.random() * 0.2)),
          );
          await this.adapter.markRetryFailed(record.id, nextAttempt, nextAttemptAt, leaseUntil);
        }
      }

      return publishedCount;
    })().finally(() => {
      if (this.flushing === work) {
        this.flushing = null;
      }
    });

    this.flushing = work;
    return work;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flushing?.catch(() => undefined);
    await this.publisher.close();
  }
}

export interface RabbitMqConsumerOptions {
  readonly brokerUrl: string;
  readonly queueName: string;
  readonly routingKeys: readonly string[];
  readonly maxAttempts?: number;
  readonly prefetchCount?: number;
  readonly onMessage: (envelope: Record<string, unknown>) => Promise<void>;
  readonly onDeadLetter?: (reason: string, eventId: string | null) => void;
  readonly onDisconnect?: () => void;
}

/**
 * Durable RabbitMQ queue consumer with prefetch, bounded retry, and DLX routing (ADR-003).
 */
export class RabbitMqDomainConsumer {
  private connection: RecoveringChannelModel | null = null;
  private stopped = false;

  constructor(private readonly options: RabbitMqConsumerOptions) {}

  async start(): Promise<void> {
    if (this.connection || this.stopped) return;
    const conn = await connect(this.options.brokerUrl, {
      timeout: 5000,
      recovery: { initialMaxRetries: 0, setup: (model: ChannelModel) => this.subscribe(model) },
    });
    conn.on("error", () => this.options.onDisconnect?.());
    conn.on("disconnect", () => this.options.onDisconnect?.());
    if (this.stopped) await conn.close();
    else this.connection = conn;
  }

  private async subscribe(conn: ChannelModel) {
    const channel = await conn.createConfirmChannel();
    const reconnect = () => {
      if (!this.stopped) void conn.close().catch(() => undefined);
    };
    channel.on("error", reconnect);
    channel.once("close", reconnect);
    await assertWgmsBrokerTopology(channel);
    await bindDurableQueue(channel, this.options.queueName, this.options.routingKeys);
    await channel.prefetch(this.options.prefetchCount ?? 10);
    const send = confirmedSender(channel);
    await channel.consume(this.options.queueName, (msg) => {
      if (!msg) return reconnect();
      // Losing a confirm or the channel leaves this delivery unacknowledged.
      // Closing the connection lets the broker redeliver it after resubscription.
      void this.handle(channel, send, msg).catch(reconnect);
    });
  }

  private async handle(
    channel: ConfirmChannel,
    send: ReturnType<typeof confirmedSender>,
    msg: ConsumeMessage,
  ) {
    const { messageId, correlationId, headers } = msg.properties;
    const options = { persistent: true, contentType: "application/json", messageId, correlationId };
    const queue = this.options.queueName;
    const raw = headers?.["x-wgms-attempt"] ?? 1;
    const attempt = typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 1 ? raw : 1;
    let parsed: Record<string, unknown> | undefined;
    try {
      const decoded: unknown = JSON.parse(msg.content.toString("utf8"));
      if (decoded && typeof decoded === "object" && !Array.isArray(decoded))
        parsed = decoded as Record<string, unknown>;
    } catch {
      // Do not log or retry invalid JSON.
    }
    if (parsed) {
      try {
        await this.options.onMessage(parsed);
      } catch {
        if (attempt < (this.options.maxAttempts ?? DEFAULT_MAX_CONSUMER_ATTEMPTS)) {
          await delay(Math.ceil(computeOutboxBackoffMs(attempt) * (0.8 + Math.random() * 0.2)));
          // Retry only this subscriber. Publishing on the topic would fan out again.
          await send("", queue, msg.content, {
            ...options,
            headers: { "x-wgms-attempt": attempt + 1 },
          });
          channel.ack(msg);
          return;
        }
        return this.deadLetter(channel, send, msg, "MAX_RETRIES_EXCEEDED", attempt);
      }
      channel.ack(msg);
      return;
    }
    await this.deadLetter(channel, send, msg, "MALFORMED_JSON", attempt);
  }

  private async deadLetter(
    channel: ConfirmChannel,
    send: ReturnType<typeof confirmedSender>,
    msg: ConsumeMessage,
    reason: string,
    attempt: number,
  ) {
    const { messageId, correlationId } = msg.properties;
    await send(WGMS_DOMAIN_DLX, this.options.queueName + ".dlq", msg.content, {
      messageId,
      correlationId,
      contentType: "application/json",
      headers: { "x-wgms-attempt": attempt, "x-wgms-reason": reason },
    });
    channel.ack(msg);
    const safeId =
      typeof messageId === "string" && /^[a-f0-9-]{36}$/i.test(messageId) ? messageId : null;
    this.options.onDeadLetter?.(reason, safeId);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const conn = this.connection;
    this.connection = null;
    await conn?.close().catch(() => undefined);
  }
}

/** Operator-only, one reviewed DLQ head. Closing the channel requeues any unacked original. */
export async function replayDeadLetter(
  brokerUrl: string,
  queue: string,
  expectedEventId: string,
  validate: (body: unknown) => void,
): Promise<void> {
  const conn = await connect(brokerUrl, { timeout: 5000 });
  conn.on("error", () => undefined);
  try {
    const channel = await conn.createConfirmChannel();
    channel.on("error", () => undefined);
    const msg = await channel.get(queue + ".dlq", { noAck: false });
    if (!msg) throw new Error("Dead-letter queue empty");
    const body: unknown = JSON.parse(msg.content.toString("utf8"));
    if (
      !body ||
      typeof body !== "object" ||
      !("eventId" in body) ||
      body.eventId !== expectedEventId ||
      msg.properties.messageId !== expectedEventId
    )
      throw new Error("Unexpected dead-letter head");
    validate(body);
    await confirmedSender(channel)("", queue, msg.content, {
      contentType: "application/json",
      messageId: expectedEventId,
      correlationId: msg.properties.correlationId,
    });
    channel.ack(msg);
    await channel.close();
  } finally {
    await conn.close().catch(() => undefined);
  }
}
