import { z } from "zod";

const serviceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4009),
  SERVICE_NAME: z.string().min(1).default("notification-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  USER_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  NOTIFICATION_EMAIL_ENABLED: z.enum(["true", "false"]).default("false"),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.email().optional(),
  RESEND_VERIFIED_DOMAIN: z.hostname().toLowerCase().optional(),
  RESEND_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_[A-Za-z0-9+/]{24,}={0,2}$/)
    .optional(),
  DATABASE_URL: z.string().url().optional(),
  BROKER_URL: z.url({ protocol: /^amqps?$/ }).optional(),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for notification-service without exposing secrets.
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
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    NOTIFICATION_EMAIL_ENABLED: rawEnv.NOTIFICATION_EMAIL_ENABLED,
    RESEND_API_KEY: rawEnv.RESEND_API_KEY || undefined,
    EMAIL_FROM: rawEnv.EMAIL_FROM || undefined,
    RESEND_VERIFIED_DOMAIN: rawEnv.RESEND_VERIFIED_DOMAIN || undefined,
    RESEND_WEBHOOK_SECRET: rawEnv.RESEND_WEBHOOK_SECRET || undefined,
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.NOTIFICATION_DATABASE_URL,
    BROKER_URL: rawEnv.BROKER_URL || undefined,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for notification-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for notification-service");
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    (!parsed.data.INTERNAL_SERVICE_TOKEN || !parsed.data.USER_SERVICE_ORIGIN)
  )
    throw new Error("Notification authorization must be configured");
  const env = parsed.data;
  if (
    env.NOTIFICATION_EMAIL_ENABLED === "true" &&
    (!env.RESEND_API_KEY?.startsWith("re_") ||
      !env.EMAIL_FROM ||
      !env.RESEND_VERIFIED_DOMAIN ||
      env.EMAIL_FROM.split("@")[1]?.toLowerCase() !== env.RESEND_VERIFIED_DOMAIN ||
      !env.DATABASE_URL ||
      !env.INTERNAL_SERVICE_TOKEN ||
      !env.USER_SERVICE_ORIGIN)
  )
    throw new Error(
      "Notification email requires a verified sender domain, credentials and recipient authorization",
    );
  return env;
}
