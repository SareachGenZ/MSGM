import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";

import { InboxController } from "./inbox.controller.js";
import { Inbox } from "./inbox.js";
@Module({
  controllers: [HealthController, InboxController],
  providers: [
    Inbox,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
