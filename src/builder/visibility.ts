import { blueprintForStage } from '../config/blueprint/index.js';
import type { Blueprint, ChannelSpec, Stage } from '../config/blueprint/types.js';
import { permBits } from '../core/permissions.js';
import { mergeOverwrites, overwritesToRaw, resolveRefs } from './desired.js';

const VIEW = permBits(['ViewChannel']);
const ADMIN = permBits(['Administrator']);

export interface RawOverwriteLike {
  id: string;
  type: number;
  allow: string;
  deny: string;
}

/**
 * Discord's permission resolution for one channel (guild base → @everyone overwrite → role overwrites, allows win
 * over denies among roles). Member-specific overwrites are not used by REBORN and are ignored here.
 */
export function effectivePermissions(
  everyoneId: string,
  rolePermissions: Map<string, bigint>,
  memberRoleIds: string[],
  overwrites: RawOverwriteLike[],
): bigint {
  let perms = rolePermissions.get(everyoneId) ?? 0n;
  for (const id of memberRoleIds) perms |= rolePermissions.get(id) ?? 0n;
  if ((perms & ADMIN) === ADMIN) return ~0n;
  const everyone = overwrites.find((o) => o.id === everyoneId);
  if (everyone) perms = (perms & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites)
    if (o.type === 0 && o.id !== everyoneId && memberRoleIds.includes(o.id)) {
      allow |= BigInt(o.allow);
      deny |= BigInt(o.deny);
    }
  return (perms & ~deny) | allow;
}

export function canView(
  everyoneId: string,
  rolePermissions: Map<string, bigint>,
  memberRoleIds: string[],
  overwrites: RawOverwriteLike[],
): boolean {
  return (effectivePermissions(everyoneId, rolePermissions, memberRoleIds, overwrites) & VIEW) === VIEW;
}

/** Personas used in reports and tests (blueprint role keys; @everyone is implicit). */
export const PERSONAS: Record<string, string[]> = {
  'New member (unverified)': [],
  'Verified member': ['verified'],
  'Verified + Bump Reminder': ['verified', 'bump_reminder'],
  Moderator: ['verified', 'moderator'],
  Administrator: ['verified', 'admin'],
  Founder: ['verified', 'founder'],
};

/**
 * Channels of a stage visible to a persona, computed from the blueprint (role keys stand in for Discord ids).
 * Archived channels exist only on servers migrated from the original layout; include them for that view.
 */
export function visibleChannels(
  stage: Stage,
  roleKeys: string[],
  opts: { includeArchived?: boolean; blueprint?: Blueprint } = {},
): ChannelSpec[] {
  const bp = blueprintForStage(stage, opts.blueprint);
  const everyoneId = '@everyone';
  const rolePerms = new Map<string, bigint>([[everyoneId, permBits(bp.everyonePermissions)]]);
  for (const r of bp.roles) rolePerms.set(r.key, permBits(r.permissions));
  const resolve = (kind: string, key?: string) => (kind === 'everyone' ? everyoneId : key);
  return bp.channels.filter((spec) => {
    if (spec.archived && !opts.includeArchived) return false;
    const cat = bp.categories.find((c) => c.key === spec.category);
    const raw = resolveRefs(
      overwritesToRaw(mergeOverwrites(cat?.overwrites ?? [], spec.overwrites)),
      resolve,
    ) as RawOverwriteLike[];
    return canView(everyoneId, rolePerms, roleKeys, raw);
  });
}
