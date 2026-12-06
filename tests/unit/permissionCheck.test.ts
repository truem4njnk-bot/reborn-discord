import { describe, expect, it } from 'vitest';
import {
  botPermissionsIn,
  changedOverwriteBits,
  checkChannelChange,
  type BotIdentity,
  type RawOverwrite,
} from '../../src/builder/permissionCheck.js';
import { permBits, permNames } from '../../src/core/permissions.js';
import type { Perm } from '../../src/config/blueprint/types.js';

const bits = (...p: Perm[]) => permBits(p).toString();
const BASE: Perm[] = [
  'ViewChannel',
  'ManageChannels',
  'ManageRoles',
  'SendMessages',
  'AddReactions',
  'Connect',
  'ReadMessageHistory',
];
const bot = (perms: Perm[] = BASE): BotIdentity => ({
  everyoneId: 'E',
  userId: 'U',
  roleIds: ['B'],
  rolePermissions: new Map([
    ['E', 0n],
    ['B', permBits(perms)],
  ]),
});
const ow = (id: string, allow: Perm[] = [], deny: Perm[] = [], type = 0): RawOverwrite => ({
  id,
  type,
  allow: bits(...allow),
  deny: bits(...deny),
});

/** The production ARCHIVE category before the fix: @everyone denied AddReactions/Connect, bot not re-allowed. */
const archiveOld = [ow('E', [], ['ViewChannel', 'AddReactions', 'Connect']), ow('B', ['ViewChannel'])];
const archiveFixed = [
  ow('E', [], ['ViewChannel', 'AddReactions', 'Connect']),
  ow('B', ['ViewChannel', 'AddReactions', 'Connect']),
];

describe('Discord overwrite permission rule', () => {
  it('checks overwrite bits against the parent category, not only the guild', () => {
    const current = [ow('E', [], ['ViewChannel']), ow('B', ['ViewChannel'])];
    const next = [ow('E', [], ['ViewChannel', 'AddReactions', 'Connect']), ow('B', ['ViewChannel'])];
    const problems = checkChannelChange(bot(), { current, next, parent: archiveOld, parentName: 'ARCHIVE' });
    expect(problems).toHaveLength(1);
    expect(problems[0]!.missing.sort()).toEqual(['AddReactions', 'Connect']);
    expect(problems[0]!.message).toContain('category "ARCHIVE"');
    expect(checkChannelChange(bot(), { current, next, parent: archiveFixed })).toEqual([]);
    // The same change at the top level (guild permissions) is fine.
    expect(checkChannelChange(bot(), { current, next, parent: null })).toEqual([]);
  });

  it('a Manage Roles overwrite for the bot in the channel lifts the restriction (owner workaround)', () => {
    const current = [ow('E', [], ['ViewChannel']), ow('B', ['ViewChannel', 'ManageChannels', 'ManageRoles'])];
    const next = [ow('E', [], ['ViewChannel', 'AddReactions', 'Connect']), ow('B', ['ViewChannel'])];
    expect(checkChannelChange(bot(), { current, next, parent: archiveOld })).toEqual([]);
    const member = [...current.slice(0, 1), ow('B', ['ViewChannel']), ow('U', ['ManageRoles'], [], 1)];
    expect(checkChannelChange(bot(), { current: member, next, parent: archiveOld })).toEqual([]);
  });

  it('only bits that change are checked; unchanged bits the bot lacks are tolerated', () => {
    const quarantine = ow('Q', [], ['ViewChannel', 'UseExternalApps']);
    const current = [ow('E', [], ['ViewChannel']), ow('B', ['ViewChannel']), quarantine];
    const next = [ow('E', [], ['ViewChannel', 'SendMessages']), ow('B', ['ViewChannel']), quarantine];
    expect(permNames(changedOverwriteBits(current, next))).toEqual(['SendMessages']);
    expect(checkChannelChange(bot(), { current, next, parent: null })).toEqual([]);
    // Removing the foreign overwrite would touch bits the bot does not hold.
    const wiped = next.slice(0, 2);
    expect(checkChannelChange(bot(), { current, next: wiped, parent: null })[0]?.missing).toContain(
      'UseExternalApps',
    );
  });

  it('requires View Channel, Manage Channels and (for permissions) Manage Roles on the channel itself', () => {
    const locked = [ow('E', [], ['ViewChannel'])];
    const p = checkChannelChange(bot(), { current: locked, next: locked, parent: null });
    expect(p[0]?.where).toBe('the channel');
    expect(botPermissionsIn(bot(), locked)).toBe(0n);
    const noRoles = checkChannelChange(bot(BASE.filter((x) => x !== 'ManageRoles')), {
      current: [],
      next: [ow('E', [], ['SendMessages'])],
      parent: null,
    });
    expect(noRoles[0]?.missing).toContain('ManageRoles');
  });

  it('Administrator bypasses every check (never required by REBORN)', () => {
    const admin = bot(['Administrator']);
    expect(
      checkChannelChange(admin, { current: [ow('E', [], ['ViewChannel'])], next: [], parent: archiveOld }),
    ).toEqual([]);
  });
});
