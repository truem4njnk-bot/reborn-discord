import type { Perm } from '../config/blueprint/types.js';
import { permBits, permNames } from '../core/permissions.js';

/**
 * Mirrors the checks Discord runs before it accepts a channel change from a bot that is NOT an Administrator, so a
 * plan that Discord would reject with 50013 "Missing Permissions" is blocked during the dry run instead of failing
 * halfway through a real migration.
 *
 * Discord rules modelled here (Modify Channel / Create Guild Channel / Edit Channel Permissions):
 *  1. Editing a channel needs View Channel and Manage Channels in that channel.
 *  2. Changing permission_overwrites also needs Manage Roles ("Manage Permissions") in that channel.
 *  3. Every permission bit that an overwrite allows or denies must be held by the bot in the PARENT CATEGORY of the
 *     channel (for a category or a channel without a category: in the guild). Holding it in the guild is not enough
 *     when the parent category denies it to the bot.
 *  4. Exception to 3: an explicit Manage Roles allow for the bot (its role or its member) inside the channel lifts the
 *     restriction. This is why a hand-made overwrite on one channel made exactly that one channel work.
 *  5. Without View Channel a bot holds no channel permissions at all.
 */

export interface RawOverwrite {
  id: string;
  type: number;
  allow: string;
  deny: string;
}

export interface BotIdentity {
  everyoneId: string;
  userId: string;
  roleIds: string[];
  rolePermissions: Map<string, bigint>;
}

const ADMIN = permBits(['Administrator']);
const VIEW = permBits(['ViewChannel']);
const MANAGE_CHANNELS = permBits(['ManageChannels']);
const MANAGE_ROLES = permBits(['ManageRoles']);
const ALL = (1n << 64n) - 1n;

export function botGuildPermissions(bot: BotIdentity): bigint {
  let perms = bot.rolePermissions.get(bot.everyoneId) ?? 0n;
  for (const id of bot.roleIds) perms |= bot.rolePermissions.get(id) ?? 0n;
  return (perms & ADMIN) === ADMIN ? ALL : perms;
}

export function isAdministrator(bot: BotIdentity): boolean {
  return botGuildPermissions(bot) === ALL;
}

/** The bot's permissions inside a channel or category with the given overwrites (null: guild level). */
export function botPermissionsIn(bot: BotIdentity, overwrites: RawOverwrite[] | null): bigint {
  let perms = botGuildPermissions(bot);
  if (perms === ALL || overwrites === null) return perms;
  const everyone = overwrites.find((o) => o.id === bot.everyoneId);
  if (everyone) perms = (perms & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites)
    if (o.type === 0 && o.id !== bot.everyoneId && bot.roleIds.includes(o.id)) {
      allow |= BigInt(o.allow);
      deny |= BigInt(o.deny);
    }
  perms = (perms & ~deny) | allow;
  const member = overwrites.find((o) => o.type === 1 && o.id === bot.userId);
  if (member) perms = (perms & ~BigInt(member.deny)) | BigInt(member.allow);
  return (perms & VIEW) === VIEW ? perms : 0n;
}

/** Rule 4: an explicit Manage Roles allow for the bot inside the channel itself. */
export function hasManageRolesOverwrite(bot: BotIdentity, overwrites: RawOverwrite[]): boolean {
  return overwrites.some(
    (o) =>
      (BigInt(o.allow) & MANAGE_ROLES) === MANAGE_ROLES &&
      ((o.type === 0 && bot.roleIds.includes(o.id)) || (o.type === 1 && o.id === bot.userId)),
  );
}

const key = (o: RawOverwrite) => `${o.type}:${o.id}`;

/** Bits whose allow/deny state changes between two overwrite lists (added, removed or edited targets). */
export function changedOverwriteBits(before: RawOverwrite[], after: RawOverwrite[]): bigint {
  const b = new Map(before.map((o) => [key(o), o]));
  const a = new Map(after.map((o) => [key(o), o]));
  let bits = 0n;
  for (const k of new Set([...b.keys(), ...a.keys()])) {
    const x = b.get(k);
    const y = a.get(k);
    bits |= BigInt(x?.allow ?? '0') ^ BigInt(y?.allow ?? '0');
    bits |= BigInt(x?.deny ?? '0') ^ BigInt(y?.deny ?? '0');
  }
  return bits;
}

export interface ChannelChange {
  /** Current overwrites of the channel; null when the channel is being created. */
  current: RawOverwrite[] | null;
  /** Overwrites after the change; undefined when the change does not touch permissions. */
  next?: RawOverwrite[];
  /** Overwrites of the category the channel is in once the change is applied; null for categories and top level. */
  parent: RawOverwrite[] | null;
  /** Human-readable parent name for messages. */
  parentName?: string;
}

export interface PermissionProblem {
  missing: Perm[];
  where: string;
  message: string;
}

/** Returns what Discord would reject, or an empty list. */
export function checkChannelChange(bot: BotIdentity, change: ChannelChange): PermissionProblem[] {
  if (isAdministrator(bot)) return [];
  const problems: PermissionProblem[] = [];
  const where = change.parent ? `category "${change.parentName ?? 'parent'}"` : 'the server';

  // Rules 1 and 2: rights on the channel itself (for a new channel: where it is created).
  const own =
    change.current === null ? botPermissionsIn(bot, change.parent) : botPermissionsIn(bot, change.current);
  const needOwn = MANAGE_CHANNELS | VIEW | (change.next ? MANAGE_ROLES : 0n);
  const missingOwn = needOwn & ~own;
  if (missingOwn) {
    const perms = permNames(missingOwn);
    problems.push({
      missing: perms,
      where: change.current === null ? where : 'the channel',
      message: `bot lacks ${perms.join(', ')} ${change.current === null ? `in ${where}` : 'in the channel itself'}`,
    });
  }

  // Rules 3 and 4: every allow/deny bit that changes must be held in the parent category (or guild).
  if (change.next) {
    if (change.current && hasManageRolesOverwrite(bot, change.current)) return problems;
    const touched = changedOverwriteBits(change.current ?? [], change.next);
    const held = botPermissionsIn(bot, change.parent);
    const missing = touched & ~held;
    if (missing) {
      const perms = permNames(missing);
      problems.push({
        missing: perms,
        where,
        message: `the new permission overwrites set ${perms.join(', ')}, which the bot does not hold in ${where}`,
      });
    }
  }
  return problems;
}

/** Fix instructions shared by the dry-run report and runtime errors. */
export const MISSING_PERMISSIONS_HELP =
  'Discord only lets a bot allow/deny permissions it holds itself in the parent category. Do not grant Administrator: ' +
  'update the code (blueprint gives the bot role these permissions where it manages them), make sure the bot role has ' +
  'the BUILD permission set (npm run invite-urls), then run plan again. See docs/MIGRATION.md "Missing Permissions".';
