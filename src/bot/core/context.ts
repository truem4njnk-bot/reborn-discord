import type { Client } from 'discord.js';
import type { ResourceStore } from '../../builder/resources.js';
import type { Db } from '../../core/db.js';
import type { Env } from '../../core/env.js';
import type { Logger } from '../../core/logger.js';
import type { ConfigService } from '../config.js';
import type { LogService } from './logs.js';

export interface BotContext {
  client: Client;
  db: Db;
  env: Env;
  logger: Logger;
  config: ConfigService;
  resources: ResourceStore;
  logs: LogService;
  startedAt: number;
  /** Runtime counters exposed by /health and the health endpoint. */
  metrics: { interactions: number; errors: number; moderationActions: number; lastError?: string };
}
