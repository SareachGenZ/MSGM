import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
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
export class AppModule {}
