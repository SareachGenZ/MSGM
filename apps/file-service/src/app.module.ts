import { Module } from "@nestjs/common";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { PrivateStorage } from "./storage.js";
import { HealthController } from "./health/health.controller.js";
import { UploadController } from "./upload.controller.js";
import { Uploads } from "./uploads.js";
import { FileLifecycle } from "./lifecycle.js";

@Module({
  controllers: [HealthController, UploadController],
  providers: [
    Uploads,
    FileLifecycle,
    {
      provide: PrivateStorage,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) => new PrivateStorage(env),
    },
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
