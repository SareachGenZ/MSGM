import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { RabbitMqDomainConsumer } from "@wgms/observability";
import { PrismaClient } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { applyProjection, routingKeys } from "./projections.js";

@Injectable()
export class ProjectionConsumer implements OnModuleInit, OnModuleDestroy {
  private db?: PrismaClient;
  private consumer?: RabbitMqDomainConsumer;

  constructor(@Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv) {}

  async onModuleInit() {
    if (!this.env.BROKER_URL) return;
    if (!this.env.DATABASE_URL) throw new Error("Reporting consumer requires a database");
    const db = new PrismaClient({ datasourceUrl: this.env.DATABASE_URL });
    this.db = db;
    this.consumer = new RabbitMqDomainConsumer({
      brokerUrl: this.env.BROKER_URL,
      queueName: "wgms.reporting.events",
      routingKeys,
      onMessage: async (event) => {
        await applyProjection(db, event);
      },
      onDisconnect: () => Logger.warn("Reporting broker disconnected. Reconnecting."),
      onDeadLetter: (reason) => Logger.warn(`Reporting message dead-lettered (${reason})`),
    });
    await this.consumer.start();
  }

  async onModuleDestroy() {
    await this.consumer?.stop();
    await this.db?.$disconnect();
  }
}
