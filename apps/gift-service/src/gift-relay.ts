import { Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import {
  createPrismaOutboxRelayAdapter,
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
} from "@wgms/observability";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";

export class GiftRelay implements OnModuleInit, OnModuleDestroy {
  private readonly runner?: OutboxRelayRunner;
  constructor(db: PrismaClient, env: ServiceEnv) {
    if (!env.DATABASE_URL || !env.BROKER_URL) return;
    const publisher = new RabbitMqDomainPublisher(env.BROKER_URL, {
      queueName: env.AUDIT_SERVICE_QUEUE,
      routingKeys: ["gift.#"],
    });
    this.runner = new OutboxRelayRunner(
      createPrismaOutboxRelayAdapter(() => db),
      publisher,
      {
        pollIntervalMs: env.OUTBOX_RELAY_INTERVAL_MS,
        onError: () => Logger.warn("Gift outbox poll failed. Retrying.", GiftRelay.name),
      },
    );
  }
  onModuleInit() {
    this.runner?.start();
  }
  async onModuleDestroy() {
    await this.runner?.stop();
  }
}
