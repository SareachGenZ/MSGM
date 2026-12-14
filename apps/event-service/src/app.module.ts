import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";

import { PrismaClient } from "../generated/prisma/index.js";
import { EventDetails } from "./event-details.js";
import { StaffStateController } from "./staff-state.controller.js";
import { EventController } from "./event.controller.js";

class EventDatabase extends PrismaClient {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Module({
  controllers: [HealthController, EventController, StaffStateController],
  providers: [
    {
      provide: EventDatabase,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) =>
        new EventDatabase(env.DATABASE_URL ? { datasourceUrl: env.DATABASE_URL } : {}),
    },
    {
      provide: EventDetails,
      inject: [EventDatabase],
      useFactory: (db: EventDatabase) => new EventDetails(db),
    },
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
