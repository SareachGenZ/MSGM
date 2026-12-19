import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { configureGateway } from "./gateway.js";
import { parseServiceEnv } from "./config/env.js";

async function bootstrap() {
  const env = parseServiceEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });
  app.useBodyParser("json", { limit: "2mb" });
  configureGateway(app, env);
  app.enableShutdownHooks();
  await app.listen(env.PORT, env.HOST);
  Logger.log(`${env.SERVICE_NAME} listening on ${env.HOST}:${env.PORT}`, "Bootstrap");
}

void bootstrap();
