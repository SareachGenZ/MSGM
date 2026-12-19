import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";

import { InboxController } from "./inbox.controller.js";
import { Inbox } from "./inbox.js";
import { WebhookController } from "./webhook.js";
import { DeliveryWorker } from "./delivery.js";
@Module({
  controllers: [HealthController, InboxController, WebhookController],
  providers: [
    Inbox,
    DeliveryWorker,
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
