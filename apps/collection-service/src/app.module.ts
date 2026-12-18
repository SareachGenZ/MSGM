import { Module, Logger } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { AdmissionController, CollectionDatabase } from "./admission.controller.js";
import { HealthController } from "./health/health.controller.js";

import { ReviewController } from "./review.controller.js";
import { SessionsController } from "./sessions.controller.js";
import {
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
  createPrismaOutboxRelayAdapter,
} from "@wgms/observability";

@Module({
  controllers: [HealthController, AdmissionController, SessionsController, ReviewController],
  providers: [
    {
      provide: "COLLECTION_RELAY",
      inject: [CollectionDatabase, SERVICE_ENV_TOKEN],
      useFactory: (db: CollectionDatabase, env: ServiceEnv) => {
        if (!env.DATABASE_URL || !env.BROKER_URL) return {};
        const runner = new OutboxRelayRunner(
          createPrismaOutboxRelayAdapter(() => db),
          new RabbitMqDomainPublisher(env.BROKER_URL, {
            queueName: env.AUDIT_SERVICE_QUEUE,
            routingKeys: ["collection.#"],
          }),
          {
            onError: () =>
              Logger.warn("Collection outbox poll failed. Retrying.", "CollectionRelay"),
          },
        );
        return { onModuleInit: () => runner.start(), onModuleDestroy: () => runner.stop() };
      },
    },

    {
      provide: CollectionDatabase,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) =>
        new CollectionDatabase(env.DATABASE_URL ? { datasourceUrl: env.DATABASE_URL } : {}),
    },
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
