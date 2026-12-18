import { z } from "zod";

const serviceEnvSchema = z.object({
  USER_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GIFT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  EVENT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  BROKER_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  AUDIT_SERVICE_QUEUE: z.string().min(1).default("wgms.audit.events"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4007),
  SERVICE_NAME: z.string().min(1).default("collection-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  DATABASE_URL: z.string().url().optional(),
  INTERNAL_SERVICE_TOKEN: z.string().optional(),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for collection-service without exposing secrets.
 */
export function parseServiceEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ServiceEnv {
  const parsed = serviceEnvSchema.safeParse({
    USER_SERVICE_ORIGIN: rawEnv.USER_SERVICE_ORIGIN || undefined,
    GIFT_SERVICE_ORIGIN: rawEnv.GIFT_SERVICE_ORIGIN || undefined,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    BROKER_URL: rawEnv.BROKER_URL || undefined,
    AUDIT_SERVICE_QUEUE: rawEnv.AUDIT_SERVICE_QUEUE || undefined,
    NODE_ENV: rawEnv.NODE_ENV,
    HOST: rawEnv.HOST,
    PORT: rawEnv.PORT,
    SERVICE_NAME: rawEnv.SERVICE_NAME,
    LOG_LEVEL: rawEnv.LOG_LEVEL,
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.COLLECTION_DATABASE_URL,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for collection-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for collection-service");
  }
  return parsed.data;
}
