import "dotenv/config";
import { z } from "zod";

const durationRegex = /^\d+(ms|s|m|h|d)$/;

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(8000),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:5173"),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .regex(durationRegex, "Must be a duration like 15m, 1h")
    .default("15m"),

  JWT_REFRESH_SECRET: z
    .string()
    .min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_REFRESH_EXPIRES_IN: z
    .string()
    .regex(durationRegex, "Must be a duration like 7d, 30d")
    .default("7d"),

  DEVICE_ACCESS_EXPIRES_IN: z.string().regex(durationRegex).default("60m"),
  DEVICE_REFRESH_EXPIRES_IN: z.string().regex(durationRegex).default("30d"),

  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.email().default("noreply@guardly.local"),
  EMAIL_LOG_PREVIEW: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),

  FCM_PROJECT_ID: z.string().optional(),
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),

  POLICY_SIGNING_KID: z.string().default("pol-dev-2026-01"),
  POLICY_SIGNING_PRIVATE_KEY: z.string().optional(),

  MIN_SUPPORTED_CLIENT_VERSION: z.string().default("0.1.0"),
});

export const env = envSchema.parse(process.env);
if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
  throw new Error("Access and refresh signing secrets must be distinct");
}
if (env.NODE_ENV === "production" && !env.POLICY_SIGNING_PRIVATE_KEY) {
  throw new Error("Production requires POLICY_SIGNING_PRIVATE_KEY");
}
if (env.EMAIL_LOG_PREVIEW && env.NODE_ENV !== "development") {
  throw new Error("EMAIL_LOG_PREVIEW can only be enabled in development");
}

export type Env = typeof env;
