import { z } from "zod";

const serviceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4005),
  SERVICE_NAME: z.string().min(1).default("invitation-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  USER_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GUEST_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  EVENT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  BROKER_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  AUDIT_SERVICE_QUEUE: z.string().min(1).default("wgms.audit.events"),
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  DATABASE_URL: z.string().url().optional(),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for invitation-service without exposing secrets.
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
    USER_SERVICE_ORIGIN: rawEnv.USER_SERVICE_ORIGIN || undefined,
    GUEST_SERVICE_ORIGIN: rawEnv.GUEST_SERVICE_ORIGIN || undefined,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    BROKER_URL: rawEnv.BROKER_URL || undefined,
    AUDIT_SERVICE_QUEUE: rawEnv.AUDIT_SERVICE_QUEUE || undefined,
    OUTBOX_RELAY_INTERVAL_MS: rawEnv.OUTBOX_RELAY_INTERVAL_MS || undefined,
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.INVITATION_DATABASE_URL,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for invitation-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for invitation-service");
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    (!parsed.data.INTERNAL_SERVICE_TOKEN ||
      !parsed.data.USER_SERVICE_ORIGIN ||
      !parsed.data.GUEST_SERVICE_ORIGIN ||
      !parsed.data.EVENT_SERVICE_ORIGIN)
  ) {
    throw new Error("Invitation authorization and validation services must be configured");
  }
  return parsed.data;
}
