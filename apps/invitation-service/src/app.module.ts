import {
  createPrismaOutboxRelayAdapter,
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
} from "@wgms/observability";
import { Logger, Module, Inject, type OnModuleInit, type OnModuleDestroy } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";

import { InvitationController } from "./invitation.controller.js";
import { Invitations } from "./invitations.js";
@Module({
  controllers: [HealthController, InvitationController],
  providers: [
    Invitations,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule implements OnModuleInit, OnModuleDestroy {
  private readonly relay?: OutboxRelayRunner;
  constructor(
    @Inject(Invitations) invitations: Invitations,
    @Inject(SERVICE_ENV_TOKEN) env: ServiceEnv,
  ) {
    if (!env.BROKER_URL || !env.DATABASE_URL) return;
    const publisher = new RabbitMqDomainPublisher(env.BROKER_URL, {
      queueName: env.AUDIT_SERVICE_QUEUE,
      routingKeys: ["invitation.#", "rsvp.submitted"],
    });
    this.relay = new OutboxRelayRunner(
      createPrismaOutboxRelayAdapter(() => invitations.db),
      publisher,
      {
        pollIntervalMs: env.OUTBOX_RELAY_INTERVAL_MS,
        onError: () => Logger.warn("Invitation outbox poll failed. Retrying."),
      },
    );
  }
  onModuleInit() {
    this.relay?.start();
  }
  async onModuleDestroy() {
    await this.relay?.stop();
  }
}
