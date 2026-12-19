import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";
import { ProjectionConsumer } from "./projection-consumer.js";
import { DashboardController } from "./dashboard.controller.js";
import { ReportReader, SummaryController } from "./summary.controller.js";
import { ExportController } from "./export.controller.js";
import { ExportWorker } from "./export-worker.js";
import { ReportingDatabase } from "./reporting-database.js";

@Module({
  controllers: [HealthController, DashboardController, SummaryController, ExportController],
  providers: [
    ProjectionConsumer,
    ReportingDatabase,
    ReportReader,
    ExportWorker,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
