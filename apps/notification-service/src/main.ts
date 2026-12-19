import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { parseServiceEnv } from "./config/env.js";

async function bootstrap() {
  const env = parseServiceEnv();
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  app.enableShutdownHooks();
  await app.listen(env.PORT, env.HOST);
  Logger.log(`${env.SERVICE_NAME} listening on ${env.HOST}:${env.PORT}`, "Bootstrap");
}

void bootstrap();
