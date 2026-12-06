import { z } from 'zod';
import type { Db } from '../core/db.js';
import { EXTERNAL_BOTS } from '../config/externalBots.js';

const snowflake = z.string().regex(/^\d{17,20}$/);
const domain = z
  .string()
  .toLowerCase()
  .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'must be a bare domain like example.com');

/**
 * Runtime configuration, stored per guild as validated JSON. Defaults are conservative: protect first, but never
 * punish on the first automatic detection (delete + warn, timeout only on repetition). Every field is editable with
 * /config set and validated before it is saved.
 */
export const guildConfigSchema = z.object({
  verification: z
    .object({
      minAccountAgeDays: z.number().int().min(0).max(365).default(3),
      raidLockdown: z.boolean().default(false),
    })
    .prefault({}),
  moderation: z
    .object({
      enabled: z.boolean().default(true),
      exemptRoles: z.array(snowflake).max(50).default([]),
      exemptChannels: z.array(snowflake).max(100).default([]),
      antiSpam: z
        .object({
          enabled: z.boolean().default(true),
          maxMessages: z.number().int().min(3).max(30).default(6),
          windowSeconds: z.number().int().min(2).max(60).default(8),
          duplicateThreshold: z.number().int().min(2).max(10).default(3),
        })
        .prefault({}),
      antiRaid: z
        .object({
          enabled: z.boolean().default(true),
          joinThreshold: z.number().int().min(3).max(200).default(10),
          windowSeconds: z.number().int().min(5).max(600).default(30),
          autoLockdown: z.boolean().default(true),
        })
        .prefault({}),
      links: z
        .object({
          enabled: z.boolean().default(true),
          allowedDomains: z
            .array(domain)
            .max(200)
            .default([
              'x.com',
              'twitter.com',
              'github.com',
              'gitlab.com',
              'youtube.com',
              'youtu.be',
              'medium.com',
              'substack.com',
              'notion.so',
              'figma.com',
              'npmjs.com',
              'etherscan.io',
              'solscan.io',
              'basescan.org',
              'arbiscan.io',
              'producthunt.com',
              'indiehackers.com',
              'linkedin.com',
              'discord.com',
              'tenor.com',
              'giphy.com',
            ]),
          blockedDomains: z.array(domain).max(500).default([]),
          blockShorteners: z.boolean().default(true),
          newMemberLinkHours: z.number().int().min(0).max(720).default(24),
        })
        .prefault({}),
      invites: z
        .object({
          enabled: z.boolean().default(true),
          allowedGuildIds: z.array(snowflake).max(50).default([]),
        })
        .prefault({}),
      mentions: z.object({ maxMentions: z.number().int().min(2).max(50).default(5) }).prefault({}),
      warnThresholdForTimeout: z.number().int().min(1).max(10).default(3),
      warnWindowDays: z.number().int().min(1).max(90).default(30),
      timeoutMinutes: z.number().int().min(1).max(40320).default(60),
    })
    .prefault({}),
  reputation: z
    .object({
      enabled: z.boolean().default(true),
      cooldownSeconds: z.number().int().min(10).max(3600).default(60),
      dailyCap: z.number().int().min(1).max(500).default(40),
      minMessageLength: z.number().int().min(1).max(200).default(15),
      communityMemberThreshold: z.number().int().min(10).max(100000).default(150),
      excludedChannels: z.array(snowflake).max(100).default([]),
    })
    .prefault({}),
  tickets: z.object({ maxOpenPerUser: z.number().int().min(1).max(5).default(1) }).prefault({}),
  marketplace: z
    .object({
      requireCommunityMember: z.boolean().default(true),
      minMembershipDays: z.number().int().min(0).max(365).default(3),
      dailySubmissionLimit: z.number().int().min(1).max(20).default(2),
    })
    .prefault({}),
  earlySupporter: z
    .object({
      autoGrant: z.boolean().default(true),
      firstVerifiedMembers: z.number().int().min(0).max(100000).default(500),
    })
    .prefault({}),
  growth: z
    .object({
      milestones: z
        .array(z.number().int().positive())
        .max(50)
        .default([50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000]),
      announceMilestones: z.boolean().default(true),
      weeklyReport: z.boolean().default(true),
      bumpReminders: z.boolean().default(true),
    })
    .prefault({}),
  externalBots: z
    .object({
      monitor: z.boolean().default(true),
      ids: z
        .object({
          disboard: snowflake.default(EXTERNAL_BOTS.find((b) => b.key === 'disboard')!.defaultUserId),
          wick: snowflake.default(EXTERNAL_BOTS.find((b) => b.key === 'wick')!.defaultUserId),
          statbot: snowflake.default(EXTERNAL_BOTS.find((b) => b.key === 'statbot')!.defaultUserId),
        })
        .prefault({}),
      alertOnUnknownBots: z.boolean().default(true),
    })
    .prefault({}),
});

export type GuildConfig = z.infer<typeof guildConfigSchema>;

export function defaultConfig(): GuildConfig {
  return guildConfigSchema.parse({});
}

export class ConfigService {
  private cache = new Map<string, GuildConfig>();
  constructor(private readonly db: Db) {}

  get(guildId: string): GuildConfig {
    const cached = this.cache.get(guildId);
    if (cached) return cached;
    const row = this.db.prepare('SELECT json FROM guild_config WHERE guild_id = ?').get(guildId) as
      { json: string } | undefined;
    let cfg: GuildConfig;
    try {
      cfg = guildConfigSchema.parse(row ? JSON.parse(row.json) : {});
    } catch {
      cfg = defaultConfig();
    }
    this.cache.set(guildId, cfg);
    return cfg;
  }

  save(guildId: string, cfg: GuildConfig): GuildConfig {
    const parsed = guildConfigSchema.parse(cfg);
    this.db
      .prepare(
        'INSERT INTO guild_config (guild_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at',
      )
      .run(guildId, JSON.stringify(parsed), Date.now());
    this.cache.set(guildId, parsed);
    return parsed;
  }

  /** Set a dotted path (e.g. "moderation.timeoutMinutes") from a user-supplied string, validated by the schema. */
  setPath(guildId: string, path: string, rawValue: string): { before: unknown; after: unknown } {
    if (!/^[a-zA-Z]+(\.[a-zA-Z]+){1,3}$/.test(path)) throw new ConfigError('Invalid key format.');
    const cfg = structuredClone(this.get(guildId)) as Record<string, unknown>;
    const parts = path.split('.');
    let node = cfg;
    for (const p of parts.slice(0, -1)) {
      const next = node[p];
      if (!next || typeof next !== 'object' || Array.isArray(next))
        throw new ConfigError(`Unknown key "${path}".`);
      node = next as Record<string, unknown>;
    }
    const leaf = parts.at(-1)!;
    if (!(leaf in node)) throw new ConfigError(`Unknown key "${path}".`);
    const before = node[leaf];
    node[leaf] = coerce(before, rawValue);
    const result = guildConfigSchema.safeParse(cfg);
    if (!result.success)
      throw new ConfigError(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    this.save(guildId, result.data);
    return { before, after: node[leaf] };
  }
}

export class ConfigError extends Error {}

function coerce(template: unknown, raw: string): unknown {
  const v = raw.trim();
  if (typeof template === 'boolean') {
    if (['true', 'on', 'yes', '1'].includes(v.toLowerCase())) return true;
    if (['false', 'off', 'no', '0'].includes(v.toLowerCase())) return false;
    throw new ConfigError('Expected true or false.');
  }
  if (typeof template === 'number') {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new ConfigError('Expected a number.');
    return n;
  }
  if (Array.isArray(template)) {
    if (v === '' || v === '[]') return [];
    const items = v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return typeof template[0] === 'number'
      ? items.map(Number)
      : items.map((s) => s.replace(/^<[#@&!]*(\d+)>$/, '$1'));
  }
  if (typeof template === 'string') return v;
  throw new ConfigError('This key cannot be set directly.');
}

/** Flattened view for /config view. */
export function flattenConfig(obj: unknown, prefix = ''): [string, string][] {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    return Object.entries(obj).flatMap(([k, v]) => flattenConfig(v, prefix ? `${prefix}.${k}` : k));
  }
  return [[prefix, Array.isArray(obj) ? (obj.length ? obj.join(', ') : '(none)') : String(obj)]];
}
