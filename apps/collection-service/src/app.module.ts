import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { AdmissionController, CollectionDatabase } from "./admission.controller.js";
import { HealthController } from "./health/health.controller.js";

@Module({
  controllers: [HealthController, AdmissionController],
  providers: [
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
