import { z } from "zod";
const origin = z.url({ protocol: /^https?$/ }).optional();

const serviceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4010),
  SERVICE_NAME: z.string().min(1).default("file-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  DATABASE_URL: z.string().url().optional(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  USER_SERVICE_ORIGIN: origin,
  EVENT_SERVICE_ORIGIN: origin,
  GUEST_SERVICE_ORIGIN: origin,
  REPORTING_SERVICE_ORIGIN: origin,
  GCS_BUCKET: z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/)
    .optional(),
  GCS_SIGNER_EMAIL: z
    .email()
    .regex(/@[-a-z0-9]+\.iam\.gserviceaccount\.com$/)
    .optional(),
  GCS_TOKEN_FILE: z.string().min(1).optional(),
  FILE_DOWNLOAD_SECRET: z.string().min(32).optional(),
  FILE_CLEANUP_ENABLED: z.enum(["true", "false"]).default("false"),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for file-service without exposing secrets.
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
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.FILE_DATABASE_URL,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    USER_SERVICE_ORIGIN: rawEnv.USER_SERVICE_ORIGIN || undefined,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    GUEST_SERVICE_ORIGIN: rawEnv.GUEST_SERVICE_ORIGIN || undefined,
    REPORTING_SERVICE_ORIGIN: rawEnv.REPORTING_SERVICE_ORIGIN || undefined,
    GCS_BUCKET: rawEnv.GCS_BUCKET || undefined,
    GCS_SIGNER_EMAIL: rawEnv.GCS_SIGNER_EMAIL || undefined,
    GCS_TOKEN_FILE: rawEnv.GCS_TOKEN_FILE || undefined,
    FILE_DOWNLOAD_SECRET: rawEnv.FILE_DOWNLOAD_SECRET || undefined,
    FILE_CLEANUP_ENABLED: rawEnv.FILE_CLEANUP_ENABLED,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for file-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for file-service");
  }
  const env = parsed.data;
  if (env.FILE_CLEANUP_ENABLED === "true" && !env.GCS_TOKEN_FILE)
    throw new Error("File cleanup requires private storage");
  if (env.FILE_DOWNLOAD_SECRET && env.FILE_DOWNLOAD_SECRET === env.INTERNAL_SERVICE_TOKEN)
    throw new Error("Use a separate file signing secret");
  if (
    (env.GCS_SIGNER_EMAIL || env.GCS_TOKEN_FILE) &&
    (!env.GCS_SIGNER_EMAIL ||
      !env.GCS_TOKEN_FILE ||
      !env.GCS_BUCKET ||
      !env.DATABASE_URL ||
      !env.INTERNAL_SERVICE_TOKEN ||
      !env.USER_SERVICE_ORIGIN ||
      !env.EVENT_SERVICE_ORIGIN)
  )
    throw new Error("Incomplete private storage configuration");
  return env;
}
