import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { ResourceStore } from '../builder/resources.js';
import { openDb } from '../core/db.js';
import { loadDotEnvFile, loadEnv } from '../core/env.js';
import { logger } from '../core/logger.js';
import { ConfigService } from './config.js';
import type { BotContext } from './core/context.js';
import { startHealthServer } from './core/health.js';
import { LogService } from './core/logs.js';
import { InteractionRouter } from './core/router.js';
import { Scheduler } from './core/scheduler.js';
import { MODULES } from './modules/index.js';

async function main() {
  loadDotEnvFile();
  const env = loadEnv();
  const db = openDb(env.DATABASE_PATH);

  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privileged: joins/leaves, onboarding, invite attribution
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged: anti-phishing, anti-spam, DISBOARD bump detection
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildModeration,
  ];
  if (env.ENABLE_PRESENCE_INTENT) intents.push(GatewayIntentBits.GuildPresences); // privileged, optional

  const client = new Client({
    intents,
    partials: [Partials.GuildMember],
    allowedMentions: { parse: [], repliedUser: false },
  });
  const resources = new ResourceStore(db, env.DISCORD_GUILD_ID);
  const ctx: BotContext = {
    client,
    db,
    env,
    logger,
    config: new ConfigService(db),
    resources,
    logs: new LogService(client, resources, logger),
    startedAt: Date.now(),
    metrics: { interactions: 0, errors: 0, moderationActions: 0 },
  };

  const router = new InteractionRouter(MODULES);
  for (const m of MODULES) m.register?.(ctx);
  client.on(Events.InteractionCreate, (i) => void router.handle(i, ctx));
  const scheduler = Scheduler.fromModules(ctx, MODULES);

  // Single-guild bot: leave any other server it gets added to.
  const enforceSingleGuild = async () => {
    for (const g of client.guilds.cache.values()) {
      if (g.id !== env.DISCORD_GUILD_ID) {
        logger.warn({ guild: g.id }, 'leaving unauthorized guild');
        await g.leave().catch(() => undefined);
      }
    }
  };
  client.on(Events.GuildCreate, () => void enforceSingleGuild());
  client.once(Events.ClientReady, async (c) => {
    logger.info({ user: c.user.tag, guilds: c.guilds.cache.size }, 'REBORN Bot ready');
    await enforceSingleGuild();
    scheduler.start();
    await ctx.logs.send('bot_status', {
      content: `REBORN Bot online · v${process.env.npm_package_version ?? '1.0.0'}`,
    });
  });
  client.on(Events.Error, (err) => logger.error({ err }, 'client error'));
  client.on(Events.Warn, (msg) => logger.warn({ msg }, 'client warning'));
  client.rest.on('rateLimited', (info) =>
    logger.warn({ route: info.route, timeToReset: info.timeToReset, global: info.global }, 'rate limited'),
  );

  const health = startHealthServer(ctx);
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    scheduler.stop();
    health.close();
    await client.destroy().catch(() => undefined);
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandled rejection'));

  await client.login(env.DISCORD_TOKEN);
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
