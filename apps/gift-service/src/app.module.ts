import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { PrismaClient } from "../generated/prisma/index.js";
import { GiftSubmission } from "./submission.js";
import { submissionAccess } from "./submission-access.js";
import { GiftController } from "./gift.controller.js";
import { GiftReads } from "./gift-reads.js";
import { GiftRelay } from "./gift-relay.js";
import { fileReferences } from "./file-references.js";
import { HealthController } from "./health/health.controller.js";

class GiftDatabase extends PrismaClient {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Module({
  controllers: [HealthController, GiftController],
  providers: [
    {
      provide: GiftRelay,
      inject: [GiftDatabase, SERVICE_ENV_TOKEN],
      useFactory: (db: GiftDatabase, env: ServiceEnv) => new GiftRelay(db, env),
    },
    {
      provide: GiftReads,
      inject: [GiftDatabase, SERVICE_ENV_TOKEN],
      useFactory: (db: GiftDatabase, env: ServiceEnv) => new GiftReads(db, env),
    },
    {
      provide: GiftDatabase,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) =>
        new GiftDatabase(env.DATABASE_URL ? { datasourceUrl: env.DATABASE_URL } : {}),
    },
    {
      provide: GiftSubmission,
      inject: [GiftDatabase, SERVICE_ENV_TOKEN],
      useFactory: (db: GiftDatabase, env: ServiceEnv) =>
        new GiftSubmission(db, submissionAccess(env), fileReferences(env)),
    },
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
