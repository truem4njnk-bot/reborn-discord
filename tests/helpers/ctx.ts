import { ResourceStore } from '../../src/builder/resources.js';
import { ConfigService } from '../../src/bot/config.js';
import type { BotContext } from '../../src/bot/core/context.js';
import { openDb } from '../../src/core/db.js';
import { logger } from '../../src/core/logger.js';

export const GUILD = '900000000000000001';

export function testContext(
  overrides: Partial<BotContext> = {},
): BotContext & { sent: { key: string; payload: unknown }[] } {
  const db = openDb(':memory:');
  const sent: { key: string; payload: unknown }[] = [];
  const ctx = {
    client: { user: { id: '900000000000000099' }, isReady: () => true, ws: { ping: 42 } } as never,
    db,
    env: {
      DISCORD_TOKEN: 'x'.repeat(60),
      DISCORD_CLIENT_ID: '900000000000000099',
      DISCORD_GUILD_ID: GUILD,
      DATABASE_PATH: ':memory:',
      BACKUP_DIR: '/tmp/reborn-test-backups',
      REPORT_DIR: '/tmp/reborn-test-reports',
      LOG_LEVEL: 'silent',
      HEALTH_HOST: '127.0.0.1',
      HEALTH_PORT: 0,
      ENABLE_PRESENCE_INTENT: false,
      DB_BACKUP_RETENTION: 14,
    },
    logger,
    config: new ConfigService(db),
    resources: new ResourceStore(db, GUILD),
    logs: {
      send: async (key: string, payload: unknown) => {
        sent.push({ key, payload });
        return 'msg';
      },
    } as never,
    startedAt: Date.now(),
    metrics: { interactions: 0, errors: 0, moderationActions: 0 },
    sent,
    ...overrides,
  };
  return ctx as BotContext & { sent: typeof sent };
}
