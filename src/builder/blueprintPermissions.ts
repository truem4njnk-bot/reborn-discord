import type { Blueprint, Perm } from '../config/blueprint/types.js';
import { permBits } from '../core/permissions.js';
import { desiredCategory, desiredChannel, resolveRefs } from './desired.js';
import { checkChannelChange, type RawOverwrite } from './permissionCheck.js';

/**
 * Static check of the blueprint against Discord's overwrite rule (see permissionCheck.ts): with only the given
 * guild-level permissions on its role (normally the BUILD profile, never Administrator), can the bot create or fully
 * rewrite every category and channel? Returns one message per category/channel Discord would reject.
 */
export function blueprintPermissionLockouts(bp: Blueprint, botGuildPerms: readonly Perm[]): string[] {
  const everyoneId = 'everyone';
  const botRoleId = 'role:bot';
  const bot = {
    everyoneId,
    userId: 'bot-user',
    roleIds: [botRoleId],
    rolePermissions: new Map<string, bigint>([
      [everyoneId, permBits(bp.everyonePermissions)],
      [botRoleId, permBits(botGuildPerms.filter((p) => p !== 'Administrator'))],
    ]),
  };
  const resolve = <T>(v: T): T =>
    resolveRefs(v, (kind, key) => (kind === 'everyone' ? everyoneId : `${kind}:${key}`));
  const raw = (body: Record<string, unknown>) => resolve(body.permission_overwrites) as RawOverwrite[];

  const problems: string[] = [];
  const catOverwrites = new Map<string, RawOverwrite[]>();
  for (const cat of bp.categories) {
    const ow = raw(desiredCategory(cat));
    catOverwrites.set(cat.key, ow);
    for (const p of checkChannelChange(bot, { current: null, next: ow, parent: null }))
      problems.push(`category ${cat.name}: ${p.message}`);
  }
  for (const ch of bp.channels) {
    const cat = bp.categories.find((c) => c.key === ch.category);
    const ow = raw(desiredChannel(ch, bp, true));
    for (const p of checkChannelChange(bot, {
      current: null,
      next: ow,
      parent: catOverwrites.get(ch.category) ?? null,
      parentName: cat?.name,
    }))
      problems.push(`#${ch.name}: ${p.message}`);
  }
  return problems;
}
