import pino from 'pino';

/** Matches Discord bot tokens and generic long secrets so they never reach a log sink. */
const TOKEN_PATTERN = /[A-Za-z\d_-]{23,28}\.[A-Za-z\d_-]{6,7}\.[A-Za-z\d_-]{27,40}/g;

export function scrubSecrets(input: string): string {
  return input.replace(TOKEN_PATTERN, '[REDACTED_TOKEN]');
}

function scrubDeep(value: unknown, depth = 0): unknown {
  if (depth > 6) return value;
  if (typeof value === 'string') return scrubSecrets(value);
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  if (value instanceof Error) {
    return {
      type: value.name,
      message: scrubSecrets(value.message),
      stack: value.stack && scrubSecrets(value.stack),
    };
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubDeep(v, depth + 1);
    return out;
  }
  return value;
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { app: 'reborn' },
  redact: {
    paths: [
      'token',
      '*.token',
      'DISCORD_TOKEN',
      '*.DISCORD_TOKEN',
      'headers.authorization',
      '*.authorization',
    ],
    censor: '[REDACTED]',
  },
  hooks: {
    logMethod(args, method) {
      method.apply(this, args.map((a) => scrubDeep(a)) as Parameters<typeof method>);
    },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export type Logger = typeof logger;
