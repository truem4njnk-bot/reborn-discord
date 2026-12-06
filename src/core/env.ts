import { z } from 'zod';

const snowflake = z.string().regex(/^\d{17,20}$/, 'must be a Discord snowflake (17-20 digits)');
const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

/**
 * Environment schema. Every value is validated at startup; the process refuses to start on invalid
 * configuration instead of failing later in an unpredictable state.
 */
export const envSchema = z.object({
  DISCORD_TOKEN: z
    .string()
    .min(50, 'DISCORD_TOKEN looks too short')
    .regex(/^[A-Za-z0-9_\-.]+$/, 'DISCORD_TOKEN contains invalid characters'),
  DISCORD_CLIENT_ID: snowflake,
  DISCORD_GUILD_ID: snowflake,
  OWNER_USER_ID: snowflake.optional(),
  DATABASE_PATH: z.string().min(1).default('./data/reborn.db'),
  BACKUP_DIR: z.string().min(1).default('./backups'),
  REPORT_DIR: z.string().min(1).default('./reports'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HEALTH_HOST: z.string().default('0.0.0.0'),
  HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(8080),
  ENABLE_PRESENCE_INTENT: bool.default(false),
  DB_BACKUP_RETENTION: z.coerce.number().int().min(1).max(365).default(14),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Never echo values: only report which variables are wrong.
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new EnvError(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  return parsed.data;
}

/** Load a .env file into process.env if present (Node >= 20.12 native support, no dependency). */
export function loadDotEnvFile(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
