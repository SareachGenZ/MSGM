import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";
import { ProjectionConsumer } from "./projection-consumer.js";

@Module({
  controllers: [HealthController],
  providers: [
    ProjectionConsumer,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
