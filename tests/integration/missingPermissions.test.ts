/**
 * Regression: production Pre-Launch migration stopped with
 *   channel.update, key: getting_started, Missing Permissions
 * and, after the owner granted Manage Channels + Manage Roles on that one channel by hand,
 *   channel.update, key: about, Missing Permissions
 *
 * Cause: Discord only accepts an overwrite bit from a non-Administrator bot when the bot holds that bit in the PARENT
 * CATEGORY. The ARCHIVE category denied @everyone AddReactions and Connect without giving them back to the bot role,
 * so every channel moved into the archive was rejected. The fake enforces that rule independently of product code.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RestGuildApi } from '../../src/builder/api.js';
import { blueprintPermissionLockouts } from '../../src/builder/blueprintPermissions.js';
import { executePlan } from '../../src/builder/executor.js';
import { ResourceStore } from '../../src/builder/resources.js';
import { apply, plan, type BuilderDeps } from '../../src/builder/service.js';
import { BLUEPRINT } from '../../src/config/blueprint/index.js';
import type { Blueprint } from '../../src/config/blueprint/types.js';
import { BUILD_PERMS, RUNTIME_ALL } from '../../src/config/permissions.js';
import { openDb, type Db } from '../../src/core/db.js';
import { logger } from '../../src/core/logger.js';
import { permBits } from '../../src/core/permissions.js';
import { BLUEPRINT_V1 } from '../fixtures/blueprint-v1/index.js';
import { FakeDiscord } from '../helpers/fakeDiscord.js';

const TOKEN = 'MTAwMDAwMDAwMDAwMDAwMDAw.GabcDE.abcdefghijklmnopqrstuvwxyz0123456789AB';
const MANAGE = permBits(['ManageChannels', 'ManageRoles']).toString();

/** The blueprint as shipped in commit 3dc81cf: the archive's bot overwrite lacked AddReactions and Connect. */
function legacyBlueprint(): Blueprint {
  return {
    ...BLUEPRINT,
    categories: BLUEPRINT.categories.map((c) =>
      c.key === 'cat_archive' || c.key === 'cat_marketplace'
        ? {
            ...c,
            overwrites: c.overwrites.map((o) =>
              o.target === 'role:bot'
                ? { ...o, allow: o.allow!.filter((p) => p !== 'AddReactions' && p !== 'Connect') }
                : o,
            ),
          }
        : c,
    ),
  };
}

describe('Missing Permissions during the Pre-Launch migration (non-Administrator bot)', () => {
  let fake: FakeDiscord;
  let db: Db;
  let v2: BuilderDeps;
  let legacy: BuilderDeps;
  let idsBefore: { channels: string[]; roles: string[] };

  beforeEach(async () => {
    fake = new FakeDiscord();
    const base = await fake.start();
    db = openDb(':memory:');
    const dir = mkdtempSync(join(tmpdir(), 'reborn-perms-'));
    const common = {
      api: new RestGuildApi({ token: TOKEN, guildId: fake.guildId, apiBase: base }),
      db,
      guildId: fake.guildId,
      appId: fake.appId,
      logger,
      backupDir: join(dir, 'backups'),
      reportDir: join(dir, 'reports'),
    };
    const v1 = { ...common, blueprint: BLUEPRINT_V1 };
    v2 = { ...common };
    legacy = { ...common, blueprint: legacyBlueprint() };

    // Original server, built long ago.
    const first = await plan(v1, 'prelaunch');
    expect((await apply(v1, 'prelaunch', first.plan.hash)).result.status).toBe('succeeded');
    // Production today: bot role on top of the hierarchy, BUILD permissions, no Administrator.
    fake.raiseBotRole();
    fake.setBotPermissions(permBits(BUILD_PERMS));
    idsBefore = {
      channels: fake.channels.map((c) => c.id).sort(),
      roles: fake.roles.map((r) => r.id).sort(),
    };
  });

  afterEach(async () => {
    await fake.stop();
  });

  const store = () => new ResourceStore(db, fake.guildId);
  const live = (key: string) => fake.channels.find((c) => c.id === store().id(key))!;
  const runUnchecked = (p: Awaited<ReturnType<typeof plan>>['plan'], bp: Blueprint) =>
    executePlan(p, {
      api: legacy.api,
      db,
      store: store(),
      guildId: fake.guildId,
      appId: fake.appId,
      logger,
      blueprint: bp,
      skipPermissionPreflight: true,
    });

  it('reproduces the production failure sequence with the old blueprint', async () => {
    const old = legacyBlueprint();
    const { plan: p1 } = await plan(legacy, 'prelaunch');
    // Without the dry-run check (old code) the run reaches Discord and is rejected at getting_started.
    const r1 = await runUnchecked(p1, old);
    expect(r1.status).toBe('failed');
    expect(r1.applied).toBeGreaterThan(0);
    expect(r1.error).toContain('Missing Permissions');
    expect(fake.rejected.at(-1)?.channelId).toBe(store().id('getting_started'));
    expect(p1.ops[r1.applied]?.key).toBe('getting_started');
    expect(p1.ops[r1.applied]?.type).toBe('channel.update');

    // Owner's workaround: Manage Channels + Manage Roles for the bot role on that one channel.
    live('getting_started').permission_overwrites!.push({
      id: fake.botRole().id,
      type: 0,
      allow: MANAGE,
      deny: '0',
    });
    const { plan: p2 } = await plan(legacy, 'prelaunch');
    const r2 = await runUnchecked(p2, old);
    expect(r2.status).toBe('failed');
    expect(fake.rejected.at(-1)?.channelId).toBe(store().id('about'));
    expect(p2.ops[r2.applied]?.key).toBe('about');
  });

  it('the dry run of the old blueprint blocks with the exact cause instead of failing halfway', async () => {
    const { plan: p } = await plan(legacy, 'prelaunch');
    const text = p.errors.join('\n');
    expect(text).toMatch(/getting_started: Discord would reject .* Missing Permissions/);
    expect(text).toMatch(/about: Discord would reject/);
    expect(text).toContain('AddReactions');
    expect(text).toContain('Connect');
    expect(text).toContain('category "ARCHIVE"');
    await expect(apply(legacy, 'prelaunch', p.hash)).rejects.toThrow(/blocking errors/);
    expect(fake.rejected).toEqual([]);
  });

  it('the static audit flags the old blueprint and passes the fixed one with BUILD permissions only', () => {
    expect(blueprintPermissionLockouts(BLUEPRINT, BUILD_PERMS)).toEqual([]);
    const legacyProblems = blueprintPermissionLockouts(legacyBlueprint(), BUILD_PERMS);
    expect(legacyProblems.length).toBeGreaterThan(0);
    expect(legacyProblems.join('\n')).toMatch(/AddReactions, Connect.*ARCHIVE/);
  });

  it('resumes the partially applied migration safely with the fix (ids, history, no Administrator)', async () => {
    // Reproduce the production state: first run failed at getting_started, workaround, second run failed at about.
    const old = legacyBlueprint();
    await runUnchecked((await plan(legacy, 'prelaunch')).plan, old);
    live('getting_started').permission_overwrites!.push({
      id: fake.botRole().id,
      type: 0,
      allow: MANAGE,
      deny: '0',
    });
    await runUnchecked((await plan(legacy, 'prelaunch')).plan, old);
    const rejectedBefore = fake.rejected.length;
    const messagesBefore = [...fake.messages.entries()].map(([k, v]) => [k, v.map((m) => m.id)]);

    // Fixed code: the dry run is clean and the archive category is corrected before any channel update.
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.errors).toEqual([]);
    const firstChannelOp = p.ops.find((o) => o.type.startsWith('channel'));
    expect(firstChannelOp?.key).toBe('cat_archive');
    expect(p.ops.map((o) => o.type)).not.toContain('channel.create');
    expect(p.ops.map((o) => o.type)).not.toContain('channel.delete');

    const { result } = await apply(v2, 'prelaunch', p.hash, { throttleMs: 1 });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe('succeeded');
    expect(fake.rejected.length).toBe(rejectedBefore);

    // Same ids, same message history, bot never Administrator, manual workaround removed.
    expect(fake.channels.map((c) => c.id).sort()).toEqual(idsBefore.channels);
    expect(fake.roles.map((r) => r.id).sort()).toEqual(idsBefore.roles);
    for (const [channelId, ids] of messagesBefore)
      for (const id of ids as string[])
        expect(fake.messages.get(channelId as string)!.some((m) => m.id === id)).toBe(true);
    expect(BigInt(fake.botRole().permissions) & permBits(['Administrator'])).toBe(0n);
    const botOw = live('getting_started').permission_overwrites!.find((o) => o.id === fake.botRole().id)!;
    expect(BigInt(botOw.allow) & permBits(['ManageRoles', 'ManageChannels'])).toBe(0n);
    expect(live('getting_started').parent_id).toBe(store().id('cat_archive'));
    expect(live('about').parent_id).toBe(store().id('cat_archive'));

    // Idempotent: nothing left to do.
    expect((await plan(v2, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('a clean migration with BUILD permissions (no Administrator) succeeds without a single rejection', async () => {
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.errors).toEqual([]);
    const { result } = await apply(v2, 'prelaunch', p.hash, { throttleMs: 1 });
    expect(result.status).toBe('succeeded');
    expect(fake.rejected).toEqual([]);
    expect((await plan(v2, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('keeps permission overwrites the blueprint does not manage (e.g. an anti-nuke quarantine role)', async () => {
    const quarantine = {
      id: fake.id(),
      name: 'Quarantine',
      color: 0,
      hoist: false,
      position: 1,
      permissions: '0',
      managed: false,
      mentionable: false,
    };
    fake.roles.push(quarantine);
    const deny = permBits(['ViewChannel', 'SendMessages', 'AddReactions']).toString();
    live('general').permission_overwrites!.push({ id: quarantine.id, type: 0, allow: '0', deny });

    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.errors).toEqual([]);
    expect(p.warnings.join('\n')).toMatch(/not managed by the blueprint are kept/);
    await apply(v2, 'prelaunch', p.hash);
    expect(live('general').permission_overwrites).toContainEqual({
      id: quarantine.id,
      type: 0,
      allow: '0',
      deny,
    });
    expect((await plan(v2, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('with only the RUNTIME profile the dry run blocks and nothing is sent to Discord', async () => {
    fake.setBotPermissions(permBits(RUNTIME_ALL));
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.errors.join('\n')).toMatch(/missing permissions required to build/);
    expect(p.errors.join('\n')).toMatch(/Discord would reject/);
    const patches = fake.requests.filter((r) => r.method !== 'GET').length;
    await expect(apply(v2, 'prelaunch', p.hash)).rejects.toThrow(/blocking errors/);
    expect(fake.requests.filter((r) => r.method !== 'GET').length).toBe(patches);
  });
});
