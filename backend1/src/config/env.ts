import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_NAME: z.string().default('Agri Equipment Rental Management System'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .default('postgresql://agri_admin:change_me@localhost:5432/agri_rental_db?schema=public'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
    .default('dev-only-insecure-secret-change-in-production-please'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('8h'),
  JWT_ISSUER: z.string().default('agri-rental-api'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(8).max(15).default(12),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(3000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(5),
  BACKUP_DIR: z.string().default('./backups'),
  ENABLE_CRON_JOBS: z
    .string()
    .transform((v) => v === 'true')
    .default('false'),
  ALERT_SCAN_CRON: z.string().default('0 */6 * * *'),
  SMS_PROVIDER: z.enum(['noop', 'custom']).default('noop'),
  WHATSAPP_PROVIDER: z.enum(['noop', 'custom']).default('noop'),
  ANTHROPIC_API_KEY: z.string().trim().default(''),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const env = {
  ...parsed.data,
  corsOriginList: parsed.data.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
};
