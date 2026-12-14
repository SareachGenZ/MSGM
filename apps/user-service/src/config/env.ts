import { z } from "zod";

const serviceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4002),
  SERVICE_NAME: z.string().min(1).default("user-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  DATABASE_URL: z.string().url().optional(),
  EVENT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  BROKER_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for user-service without exposing secrets.
 */
export function parseServiceEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ServiceEnv {
  const parsed = serviceEnvSchema.safeParse({
    NODE_ENV: rawEnv.NODE_ENV,
    HOST: rawEnv.HOST,
    PORT: rawEnv.PORT,
    SERVICE_NAME: rawEnv.SERVICE_NAME,
    LOG_LEVEL: rawEnv.LOG_LEVEL,
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.USER_DATABASE_URL,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    BROKER_URL: rawEnv.BROKER_URL || undefined,
    OUTBOX_RELAY_INTERVAL_MS: rawEnv.OUTBOX_RELAY_INTERVAL_MS || undefined,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for user-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for user-service");
  }
  return parsed.data;
}
