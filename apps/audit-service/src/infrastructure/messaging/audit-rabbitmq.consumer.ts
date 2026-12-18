import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { RabbitMqDomainConsumer } from "@wgms/observability";
import { AuditService } from "../../application/audit/audit.service.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";

const AUDIT_ROUTING_KEYS = [
  "auth.#",
  "user.#",
  "rbac.#",
  "event.#",
  "guest.#",
  "invitation.#",
  "rsvp.submitted",
  "gift.#",
  "collection.#",
  "report.#",
  "file.#",
  "audit.#",
] as const;

/**
 * Durable RabbitMQ consumer for audit-service (ADR-003).
 */
@Injectable()
export class AuditRabbitMqConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuditRabbitMqConsumer.name);
  private consumer: RabbitMqDomainConsumer | null = null;

  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.env.BROKER_URL || !this.env.DATABASE_URL) {
      return;
    }
    this.consumer = new RabbitMqDomainConsumer({
      brokerUrl: this.env.BROKER_URL,
      queueName: this.env.AUDIT_SERVICE_QUEUE,
      routingKeys: AUDIT_ROUTING_KEYS,
      onDisconnect: () => this.logger.warn("Audit broker disconnected. Reconnecting."),
      onMessage: async (envelope) => {
        await this.auditService.recordIncomingEvent(envelope);
      },
      onDeadLetter: (reason, eventId) => {
        this.logger.warn(`Dead-lettered audit message ${JSON.stringify({ reason, eventId })}`);
      },
    });
    await this.consumer.start();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.consumer) {
      await this.consumer.stop();
      this.consumer = null;
    }
  }
}
