import { z } from "zod";

const serviceEnvSchema = z.object({
  GATEWAY_MONITOR_TOKEN: z.string().min(32).optional(),
  AUTH_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  USER_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  EVENT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GUEST_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  COLLECTION_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GIFT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  FILE_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  AUDIT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  RESEND_WEBHOOK_ENABLED: z.enum(["true", "false"]).default("false"),
  NOTIFICATION_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  INVITATION_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  REPORTING_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  JWKS_URL: z.url({ protocol: /^https?$/ }).optional(),
  JWT_ISSUER: z.string().min(1).default("http://localhost:4001"),
  JWT_AUDIENCE: z.string().min(1).default("wgms-api"),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(5000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  SERVICE_NAME: z.string().min(1).default("gateway"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for gateway without exposing secrets.
 */
export function parseServiceEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ServiceEnv {
  const parsed = serviceEnvSchema.safeParse({
    GATEWAY_MONITOR_TOKEN: rawEnv.GATEWAY_MONITOR_TOKEN || undefined,
    AUTH_SERVICE_ORIGIN: rawEnv.AUTH_SERVICE_ORIGIN || undefined,
    USER_SERVICE_ORIGIN: rawEnv.USER_SERVICE_ORIGIN || undefined,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    GUEST_SERVICE_ORIGIN: rawEnv.GUEST_SERVICE_ORIGIN || undefined,
    COLLECTION_SERVICE_ORIGIN: rawEnv.COLLECTION_SERVICE_ORIGIN || undefined,
    GIFT_SERVICE_ORIGIN: rawEnv.GIFT_SERVICE_ORIGIN || undefined,
    FILE_SERVICE_ORIGIN: rawEnv.FILE_SERVICE_ORIGIN || undefined,
    AUDIT_SERVICE_ORIGIN: rawEnv.AUDIT_SERVICE_ORIGIN || undefined,
    RESEND_WEBHOOK_ENABLED: rawEnv.RESEND_WEBHOOK_ENABLED,
    NOTIFICATION_SERVICE_ORIGIN: rawEnv.NOTIFICATION_SERVICE_ORIGIN || undefined,
    INVITATION_SERVICE_ORIGIN: rawEnv.INVITATION_SERVICE_ORIGIN || undefined,
    REPORTING_SERVICE_ORIGIN: rawEnv.REPORTING_SERVICE_ORIGIN || undefined,
    JWKS_URL: rawEnv.JWKS_URL || undefined,
    JWT_ISSUER: rawEnv.JWT_ISSUER || undefined,
    JWT_AUDIENCE: rawEnv.JWT_AUDIENCE || undefined,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    UPSTREAM_TIMEOUT_MS: rawEnv.UPSTREAM_TIMEOUT_MS || undefined,
    NODE_ENV: rawEnv.NODE_ENV,
    HOST: rawEnv.HOST,
    PORT: rawEnv.PORT,
    SERVICE_NAME: rawEnv.SERVICE_NAME,
    LOG_LEVEL: rawEnv.LOG_LEVEL,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for gateway");
  }
  return parsed.data;
}
