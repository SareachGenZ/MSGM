import { Module } from "@nestjs/common";
import { PrismaClient } from "../generated/prisma/index.js";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { EventStateClient } from "./event-state.client.js";
import { GuestImportController } from "./guest-import.controller.js";
import { GuestImportService } from "./guest-import.service.js";
import { GuestTaxonomyController } from "./guest-taxonomy.controller.js";
import { GuestTaxonomyService } from "./guest-taxonomy.service.js";
import { GuestController } from "./guest.controller.js";
import { GuestService } from "./guest.service.js";
import { HealthController } from "./health/health.controller.js";
import {
  GUEST_IMPORT_FILE_ADAPTER,
  HttpGuestImportFileAdapter,
  SyntheticGuestImportFileAdapter,
  type GuestImportFileAdapter,
} from "./import-file.adapter.js";
import { InternalGuestController } from "./internal-guest.controller.js";

class GuestDatabase extends PrismaClient {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Module({
  controllers: [
    HealthController,
    GuestController,
    GuestImportController,
    GuestTaxonomyController,
    InternalGuestController,
  ],
  providers: [
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
    {
      provide: GuestDatabase,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) =>
        new GuestDatabase(env.DATABASE_URL ? { datasourceUrl: env.DATABASE_URL } : {}),
    },
    EventStateClient,
    {
      provide: GuestService,
      inject: [GuestDatabase],
      useFactory: (db: GuestDatabase) => new GuestService(db),
    },
    {
      provide: GuestTaxonomyService,
      inject: [GuestDatabase],
      useFactory: (db: GuestDatabase) => new GuestTaxonomyService(db),
    },
    {
      provide: GUEST_IMPORT_FILE_ADAPTER,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv): GuestImportFileAdapter => {
        if (env.FILE_SERVICE_ORIGIN && env.INTERNAL_SERVICE_TOKEN) {
          return new HttpGuestImportFileAdapter(
            env.FILE_SERVICE_ORIGIN,
            env.INTERNAL_SERVICE_TOKEN,
          );
        }
        return new SyntheticGuestImportFileAdapter();
      },
    },
    {
      provide: GuestImportService,
      inject: [GuestDatabase, GUEST_IMPORT_FILE_ADAPTER],
      useFactory: (db: GuestDatabase, fileAdapter: GuestImportFileAdapter) =>
        new GuestImportService(db, fileAdapter),
    },
  ],
})
export class AppModule {}
