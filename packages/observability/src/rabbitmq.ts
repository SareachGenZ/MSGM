import { connect, type Channel, type ChannelModel, type ConfirmChannel } from "amqplib";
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
  markPublished(id: string, publishedAt: Date): Promise<void>;
  markRetryFailed(id: string, attemptCount: number, nextAttemptAt: Date): Promise<void>;
}

export interface OutboxPrismaClientLike {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  readonly outboxEvent: {
    update(args: {
      where: { id: string };
      data: {
        publishedAt?: Date;
        attemptCount?: number;
        nextAttemptAt?: Date;
        leaseUntil: null;
      };
    }): Promise<unknown>;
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
    async markPublished(id, publishedAt) {
      await getClient().outboxEvent.update({
        where: { id },
        data: { publishedAt, leaseUntil: null },
      });
    },
    async markRetryFailed(id, attemptCount, nextAttemptAt) {
      await getClient().outboxEvent.update({
        where: { id },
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

/**
 * Publisher using RabbitMQ (AMQP 0-9-1) durable confirms on `wgms.domain.events`.
 */
export class RabbitMqDomainPublisher implements DomainEventPublisher {
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private connectPromise: Promise<ConfirmChannel> | null = null;
  private closed = false;

  constructor(
    private readonly brokerUrl: string,
    private readonly binding?: { queueName: string; routingKeys: readonly string[] },
  ) {}

  private async getChannel(): Promise<ConfirmChannel> {
    if (this.closed) {
      throw new Error("RabbitMQ publisher has been closed");
    }
    if (this.channel) {
      return this.channel;
    }
    if (!this.connectPromise) {
      this.connectPromise = (async () => {
        const conn = await connect(this.brokerUrl, { timeout: 5000 });
        conn.on("close", () => {
          this.connection = null;
          this.channel = null;
        });
        conn.on("error", () => {
          this.connection = null;
          this.channel = null;
        });
        const ch = await conn.createConfirmChannel();
        ch.on("close", () => {
          this.channel = null;
        });
        ch.on("error", () => {
          this.channel = null;
        });
        try {
          await assertWgmsBrokerTopology(ch);
          // A confirm alone cannot distinguish a routed message from an unbound topic.
          if (this.binding)
            await bindDurableQueue(ch, this.binding.queueName, this.binding.routingKeys);
        } catch (error) {
          await conn.close().catch(() => undefined);
          throw error;
        }
        this.connection = conn;
        this.channel = ch;
        return ch;
      })().finally(() => {
        this.connectPromise = null;
      });
    }
    return this.connectPromise;
  }

  async publish(record: WireOutboxEvent): Promise<void> {
    const channel = await this.getChannel();
    const body = Buffer.from(JSON.stringify(buildOutboxWireEnvelope(record)), "utf8");
    const routingKey = record.eventType;
    channel.publish(WGMS_DOMAIN_EXCHANGE, routingKey, body, {
      persistent: true,
      contentType: "application/json",
      messageId: record.eventId,
      correlationId: record.correlationId,
    });
    await channel.waitForConfirms();
  }

  async close(): Promise<void> {
    this.closed = true;
    const ch = this.channel;
    const conn = this.connection;
    this.channel = null;
    this.connection = null;
    await ch?.close().catch(() => undefined);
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
          await this.adapter.markPublished(record.id, new Date());
          publishedCount += 1;
        } catch {
          const nextAttempt = record.attemptCount + 1;
          const nextAttemptAt = new Date(Date.now() + computeOutboxBackoffMs(nextAttempt));
          await this.adapter.markRetryFailed(record.id, nextAttempt, nextAttemptAt);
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
}

/**
 * Durable RabbitMQ queue consumer with prefetch, bounded retry, and DLX routing (ADR-003).
 */
export class RabbitMqDomainConsumer {
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private consumerTag: string | null = null;
  private stopped = false;

  constructor(private readonly options: RabbitMqConsumerOptions) {}

  async start(): Promise<void> {
    if (this.channel || this.stopped) return;
    const conn = await connect(this.options.brokerUrl, { timeout: 5000 });
    const channel = await conn.createChannel();
    await assertWgmsBrokerTopology(channel);

    await bindDurableQueue(channel, this.options.queueName, this.options.routingKeys);

    await channel.prefetch(this.options.prefetchCount ?? 10);
    const maxAttempts = this.options.maxAttempts ?? DEFAULT_MAX_CONSUMER_ATTEMPTS;

    const { consumerTag } = await channel.consume(this.options.queueName, (msg) => {
      if (!msg) return;
      void (async () => {
        let parsed: Record<string, unknown>;
        try {
          const decoded = JSON.parse(msg.content.toString("utf8")) as unknown;
          if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
            throw new Error("Invalid domain event envelope");
          }
          parsed = decoded as Record<string, unknown>;
        } catch {
          this.options.onDeadLetter?.("MALFORMED_JSON", msg.properties.messageId ?? null);
          channel.nack(msg, false, false);
          return;
        }

        try {
          await this.options.onMessage(parsed);
          channel.ack(msg);
        } catch {
          const currentAttempt = Number(msg.properties.headers?.["x-wgms-attempt"] ?? 1);
          if (currentAttempt < maxAttempts) {
            channel.publish(WGMS_DOMAIN_EXCHANGE, msg.fields.routingKey, msg.content, {
              persistent: true,
              contentType: "application/json",
              messageId: msg.properties.messageId,
              correlationId: msg.properties.correlationId,
              headers: {
                ...(msg.properties.headers ?? {}),
                "x-wgms-attempt": currentAttempt + 1,
              },
            });
            channel.ack(msg);
          } else {
            const eventId =
              typeof parsed.eventId === "string"
                ? parsed.eventId
                : (msg.properties.messageId ?? null);
            this.options.onDeadLetter?.("MAX_RETRIES_EXCEEDED", eventId);
            channel.nack(msg, false, false);
          }
        }
      })();
    });

    this.connection = conn;
    this.channel = channel;
    this.consumerTag = consumerTag;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const ch = this.channel;
    const conn = this.connection;
    const tag = this.consumerTag;
    this.channel = null;
    this.connection = null;
    this.consumerTag = null;
    if (ch && tag) {
      await ch.cancel(tag).catch(() => undefined);
    }
    await ch?.close().catch(() => undefined);
    await conn?.close().catch(() => undefined);
  }
}
