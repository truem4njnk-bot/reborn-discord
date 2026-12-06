import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GuildApi } from './api.js';
import type { ResourceStore } from './resources.js';

/**
 * Full configuration snapshot (guild settings, roles, channels with overwrites, AutoMod rules, builder mapping).
 * Messages and member data are intentionally excluded (privacy, size). Use it for audits and manual restoration.
 */
export async function backupGuild(
  api: GuildApi,
  store: ResourceStore,
  dir: string,
  label = 'backup',
): Promise<string> {
  const [guild, roles, channels, automod] = await Promise.all([
    api.getGuild(),
    api.listRoles(),
    api.listChannels(),
    api.listAutoModRules().catch(() => []),
  ]);
  mkdirSync(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const path = join(dir, `guild-${guild.id}-${label}-${ts}.json`);
  const data = {
    format: 'reborn-guild-backup/1',
    takenAt: new Date().toISOString(),
    guild,
    roles,
    channels,
    automod,
    mapping: Object.fromEntries(store.all()),
  };
  writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 });
  return path;
}
