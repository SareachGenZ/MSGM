import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";
import { ProjectionConsumer } from "./projection-consumer.js";
import { SummaryController } from "./summary.controller.js";
import { ReportingDatabase } from "./reporting-database.js";

@Module({
  controllers: [HealthController, SummaryController],
  providers: [
    ProjectionConsumer,
    ReportingDatabase,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
