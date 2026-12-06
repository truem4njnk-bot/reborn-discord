import type { Guild, GuildMember } from 'discord.js';
import { dayKey, type Db } from '../../core/db.js';
import type { BotContext } from './context.js';
import { UserError } from './router.js';

export function roleId(ctx: BotContext, key: string): string | undefined {
  return ctx.resources.id(key);
}

export function channelId(ctx: BotContext, key: string): string | undefined {
  return ctx.resources.id(key);
}

export function requireChannelId(ctx: BotContext, key: string): string {
  const id = channelId(ctx, key);
  if (!id)
    throw new UserError('This feature is not set up yet. An administrator needs to run the Server Builder.');
  return id;
}

export async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  return guild.members.fetch(userId).catch(() => null);
}

export function hasRoleKey(ctx: BotContext, member: GuildMember, key: string): boolean {
  const id = roleId(ctx, key);
  return Boolean(id && member.roles.cache.has(id));
}

export function upsertMember(
  db: Db,
  guildId: string,
  userId: string,
  fields: Record<string, number | string | null>,
) {
  const keys = Object.keys(fields);
  const cols = ['guild_id', 'user_id', ...keys];
  const updates = keys.map((k) => `${k} = excluded.${k}`).join(', ');
  db.prepare(
    `INSERT INTO members (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT(guild_id, user_id) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`,
  ).run(guildId, userId, ...keys.map((k) => fields[k] ?? null));
}

export function recordEvent(
  db: Db,
  guildId: string,
  userId: string,
  type: string,
  meta?: Record<string, unknown>,
) {
  db.prepare('INSERT INTO member_events (guild_id, user_id, type, at, meta) VALUES (?, ?, ?, ?, ?)').run(
    guildId,
    userId,
    type,
    Date.now(),
    meta ? JSON.stringify(meta) : null,
  );
}

export function bumpDaily(
  db: Db,
  guildId: string,
  field: 'messages' | 'joins' | 'leaves' | 'verifications',
  by = 1,
) {
  db.prepare(
    `INSERT INTO daily_stats (guild_id, day, ${field}) VALUES (?, ?, ?)
     ON CONFLICT(guild_id, day) DO UPDATE SET ${field} = ${field} + excluded.${field}`,
  ).run(guildId, dayKey(), by);
}

export function setDailyMemberCount(db: Db, guildId: string, count: number) {
  db.prepare(
    `INSERT INTO daily_stats (guild_id, day, member_count) VALUES (?, ?, ?)
     ON CONFLICT(guild_id, day) DO UPDATE SET member_count = excluded.member_count`,
  ).run(guildId, dayKey(), count);
}

export function str(value: string | null | undefined, max: number, field: string, min = 1): string {
  const v = (value ?? '').trim();
  if (v.length < min)
    throw new UserError(`${field} is required${min > 1 ? ` (at least ${min} characters)` : ''}.`);
  if (v.length > max) throw new UserError(`${field} must be at most ${max} characters.`);
  return v;
}

export function optionalUrl(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new UserError('The URL is not valid. Use a full https:// link.');
  }
  if (u.protocol !== 'https:') throw new UserError('Only https:// links are accepted.');
  return u.toString();
}
