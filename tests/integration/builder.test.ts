import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RestGuildApi } from '../../src/builder/api.js';
import { ResourceStore } from '../../src/builder/resources.js';
import { describeRollback, rollbackRun } from '../../src/builder/rollback.js';
import {
  apply,
  currentStage,
  plan,
  PlanMismatchError,
  stageKey,
  type BuilderDeps,
} from '../../src/builder/service.js';
import { CHANNELS } from '../../src/config/blueprint/channels.js';
import { ROLES } from '../../src/config/blueprint/roles.js';
import { kvGet, openDb, type Db } from '../../src/core/db.js';
import { logger } from '../../src/core/logger.js';
import { FakeDiscord } from '../helpers/fakeDiscord.js';

const TOKEN = 'MTAwMDAwMDAwMDAwMDAwMDAw.GabcDE.abcdefghijklmnopqrstuvwxyz0123456789AB';

describe('Server Builder against a fake Discord REST API', () => {
  let fake: FakeDiscord;
  let db: Db;
  let deps: BuilderDeps;
  let dir: string;

  beforeEach(async () => {
    fake = new FakeDiscord();
    const base = await fake.start();
    db = openDb(':memory:');
    dir = mkdtempSync(join(tmpdir(), 'reborn-builder-'));
    deps = {
      api: new RestGuildApi({ token: TOKEN, guildId: fake.guildId, apiBase: base }),
      db,
      guildId: fake.guildId,
      appId: fake.appId,
      logger,
      backupDir: join(dir, 'backups'),
      reportDir: join(dir, 'reports'),
    };
  });

  afterEach(async () => {
    await fake.stop();
  });

  it('dry-run changes nothing on Discord', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    expect(p.ops.length).toBeGreaterThan(50);
    expect(p.errors).toEqual([]);
    expect(fake.requests.every((r) => r.method === 'GET')).toBe(true);
    expect(fake.channels).toHaveLength(0);
  });

  it('applies the pre-launch blueprint and is idempotent', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    const { result } = await apply(deps, 'prelaunch', p.hash);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe('succeeded');

    const prelaunchChannels = CHANNELS.filter((c) => c.stage === 'prelaunch' && !c.archived);
    expect(fake.channels.filter((c) => c.type !== 4)).toHaveLength(prelaunchChannels.length);
    expect(fake.guild.features).toContain('COMMUNITY');
    expect(fake.channels.find((c) => c.name === '📢・announcements')?.type).toBe(5);
    expect(fake.roles.filter((r) => !r.managed && r.id !== fake.guildId)).toHaveLength(
      ROLES.filter((r) => !r.managed).length,
    );
    const pinned = [...fake.messages.values()].flat().filter((m) => m.pinned);
    expect(pinned.length).toBe(5); // welcome, rules, choose-roles, support, bump
    expect(fake.automod.length).toBe(5);
    expect(currentStage(db, fake.guildId)).toBe('prelaunch');

    // Role order: staff first beneath the bot.
    const ordered = fake.roles
      .filter((r) => r.id !== fake.guildId)
      .sort((a, b) => b.position - a.position)
      .map((r) => r.name);
    expect(ordered[0]).toBe('REBORN');
    expect(ordered[1]).toBe('Founder');
    expect(ordered.indexOf('Verified Member')).toBeGreaterThan(ordered.indexOf('Moderator'));

    // Second run: nothing to do (no duplicates).
    const second = await plan(deps, 'prelaunch');
    expect(second.plan.ops.map((o) => o.summary)).toEqual([]);
  });

  it('activates later stages additively', async () => {
    const first = await plan(deps, 'prelaunch');
    await apply(deps, 'prelaunch', first.plan.hash);
    const before = fake.channels.length;
    const launch = await plan(deps, 'launch');
    const creates = launch.plan.ops.filter((o) => o.type === 'channel.create').map((o) => o.key);
    expect(creates.sort()).toEqual(['voice_cowork']);
    expect(launch.plan.ops.some((o) => o.type.endsWith('.delete'))).toBe(false);
    await apply(deps, 'launch', launch.plan.hash);
    expect(fake.channels.length).toBe(before + 1);
    expect((await plan(deps, 'launch')).plan.ops).toEqual([]);
    await expect(plan(deps, 'prelaunch')).rejects.toThrow(/downgrade/);
  });

  it('refuses to apply a plan that differs from the approved hash', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    fake.channels.push({
      id: fake.id(),
      type: 0,
      name: '💬・general',
      position: 0,
      permission_overwrites: [],
    });
    await expect(apply(deps, 'prelaunch', p.hash)).rejects.toBeInstanceOf(PlanMismatchError);
    expect(fake.roles.filter((r) => r.name === 'Founder')).toHaveLength(0);
  });

  it('adopts existing objects by name instead of duplicating, and never deletes unmanaged ones', async () => {
    const existing = { id: fake.id(), type: 0, name: '💬・general', position: 0, permission_overwrites: [] };
    const legacy = { id: fake.id(), type: 0, name: 'legacy-chat', position: 1, permission_overwrites: [] };
    fake.channels.push(existing, legacy);
    fake.roles.push({
      id: fake.id(),
      name: 'Moderator',
      color: 0,
      hoist: false,
      position: 1,
      permissions: '0',
      managed: false,
      mentionable: false,
    });
    fake.raiseBotRole();
    const { plan: p } = await plan(deps, 'prelaunch');
    expect(p.ops.some((o) => o.type === 'resource.adopt' && o.key === 'general')).toBe(true);
    expect(p.unmanaged.channels).toContain('legacy-chat');
    await apply(deps, 'prelaunch', p.hash);
    expect(fake.channels.filter((c) => c.name === '💬・general')).toHaveLength(1);
    expect(fake.channels.find((c) => c.id === existing.id)?.parent_id).toBeTruthy();
    expect(fake.channels.find((c) => c.id === legacy.id)).toBeDefined();
    expect(fake.roles.filter((r) => r.name === 'Moderator')).toHaveLength(1);
  });

  it('recovers panels without duplicates when the database is lost', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    await apply(deps, 'prelaunch', p.hash);
    const messageCount = [...fake.messages.values()].flat().length;
    // Fresh database: mappings gone.
    deps.db = openDb(':memory:');
    const again = await plan(deps, 'prelaunch');
    expect(again.plan.ops.filter((o) => o.type.endsWith('.create'))).toEqual([]);
    await apply(deps, 'prelaunch', again.plan.hash);
    expect([...fake.messages.values()].flat().length).toBe(messageCount);
    expect((await plan(deps, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('stops on failure and rolls back the partial run', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    fake.failNext = { method: 'POST', fragment: '/auto-moderation/rules' };
    const { result } = await apply(deps, 'prelaunch', p.hash);
    expect(result.status).toBe('failed');
    expect(fake.channels.length).toBeGreaterThan(0);
    expect(describeRollback(db, result.runId).length).toBeGreaterThan(0);

    const res = await rollbackRun(db, deps.api, new ResourceStore(db, fake.guildId), result.runId, logger);
    expect(res.failed).toEqual([]);
    expect(fake.channels).toHaveLength(0);
    expect(fake.roles.filter((r) => !r.managed && r.id !== fake.guildId)).toHaveLength(0);
    expect(fake.guild.features).not.toContain('COMMUNITY');
    expect(new ResourceStore(db, fake.guildId).all().size).toBe(0);
  });

  it('never sends parent_id in a bulk channel position update (production regression)', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    const { result } = await apply(deps, 'prelaunch', p.hash);
    expect(result.status).toBe('succeeded');
    expect(fake.bulkChannelPatches.length).toBeGreaterThan(0);
    for (const body of fake.bulkChannelPatches)
      for (const entry of body) {
        expect(entry).not.toHaveProperty('parent_id');
        expect(entry).not.toHaveProperty('lock_permissions');
      }
    // Every channel sits in its blueprint category, in blueprint order.
    const store = new ResourceStore(db, fake.guildId);
    const live = (key: string) => fake.channels.find((c) => c.id === store.id(key))!;
    const prelaunch = CHANNELS.filter((c) => c.stage === 'prelaunch' && !c.archived);
    for (const spec of prelaunch) expect(live(spec.key).parent_id).toBe(store.id(spec.category));
    for (const cat of new Set(prelaunch.map((c) => c.category))) {
      for (const voice of [false, true]) {
        const keys = prelaunch
          .filter((c) => c.category === cat && (c.kind === 'voice' || c.kind === 'stage') === voice)
          .map((c) => c.key);
        const sorted = [...keys].sort((a, b) => live(a).position - live(b).position);
        expect(sorted).toEqual(keys);
      }
    }
  });

  it('resumes a build that failed at channels.reorder without duplicating anything', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    fake.failNext = { method: 'PATCH', fragment: `/guilds/${fake.guildId}/channels` };
    const first = await apply(deps, 'prelaunch', p.hash);
    expect(first.result.status).toBe('failed');
    expect(first.result.error).toMatch(/Order categories and channels/);
    const opsBefore = p.ops.length;
    expect(first.result.applied).toBeLessThan(opsBefore);
    const journal = db.prepare('SELECT op FROM builder_journal WHERE run_id = ?').all(first.result.runId) as {
      op: string;
    }[];
    expect(journal.length).toBeGreaterThan(0);
    expect(journal.some((j) => j.op === 'channels.reorder')).toBe(false);
    const created = journal.filter((j) => j.op.endsWith('.create')).length;
    expect(new ResourceStore(db, fake.guildId).all().size).toBeGreaterThanOrEqual(created);
    expect(kvGet(db, stageKey(fake.guildId))).toBeUndefined(); // stage is recorded only after success

    const channelCount = fake.channels.length;
    const roleCount = fake.roles.length;
    const resumed = await plan(deps, 'prelaunch');
    expect(resumed.plan.errors).toEqual([]);
    // Roles, categories and channels created before the failure are reused; only work after it remains.
    expect(
      resumed.plan.ops.filter(
        (o) => o.type.endsWith('.create') && ['role', 'category', 'channel'].includes(o.kind),
      ),
    ).toEqual([]);
    expect(resumed.plan.ops.filter((o) => o.type === 'resource.adopt')).toEqual([]);
    expect(resumed.plan.ops.filter((o) => o.type.endsWith('.delete'))).toEqual([]);
    expect(resumed.plan.ops.map((o) => o.type)).toContain('channels.reorder');

    const second = await apply(deps, 'prelaunch', resumed.plan.hash);
    expect(second.result.error).toBeUndefined();
    expect(second.result.status).toBe('succeeded');
    expect(fake.channels.length).toBe(channelCount);
    expect(fake.roles.length).toBe(roleCount);
    expect(currentStage(db, fake.guildId)).toBe('prelaunch');
    expect((await plan(deps, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('moves misplaced channels one request at a time and rolls the moves back', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    await apply(deps, 'prelaunch', p.hash);
    const store = new ResourceStore(db, fake.guildId);
    const keys = ['general', 'introductions', 'rules'];
    expect(keys.length).toBeGreaterThan(1);
    const original = new Map(
      keys.map((k) => [k, fake.channels.find((c) => c.id === store.id(k))!.parent_id]),
    );
    const wrong = store.id('cat_voice')!;
    for (const k of keys) fake.channels.find((c) => c.id === store.id(k))!.parent_id = wrong;

    const fix = await plan(deps, 'prelaunch');
    const moves = fix.plan.ops.filter((o) => o.type === 'channel.move');
    expect(moves.map((o) => o.key).sort()).toEqual([...keys].sort());
    expect(
      fix.plan.ops.filter((o) => o.type === 'channel.update' && o.changes?.includes('parent_id')),
    ).toEqual([]);
    fake.bulkChannelPatches = [];
    const run = await apply(deps, 'prelaunch', fix.plan.hash);
    expect(run.result.status).toBe('succeeded');
    for (const k of keys)
      expect(fake.channels.find((c) => c.id === store.id(k))!.parent_id).toBe(original.get(k));
    for (const body of fake.bulkChannelPatches)
      for (const e of body) expect(e).not.toHaveProperty('parent_id');
    const parentPatches = fake.requests.filter(
      (r) => r.method === 'PATCH' && /^\/channels\/\d+$/.test(r.path),
    );
    expect(parentPatches.length).toBeGreaterThanOrEqual(keys.length);
    expect((await plan(deps, 'prelaunch')).plan.ops).toEqual([]);

    const res = await rollbackRun(db, deps.api, store, run.result.runId, logger);
    expect(res.failed).toEqual([]);
    for (const k of keys) expect(fake.channels.find((c) => c.id === store.id(k))!.parent_id).toBe(wrong);
  });

  it('reorders only the buckets that are out of order', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    await apply(deps, 'prelaunch', p.hash);
    const store = new ResourceStore(db, fake.guildId);
    const a = fake.channels.find((c) => c.id === store.id('rules'))!;
    const b = fake.channels.find((c) => c.id === store.id('welcome'))!;
    [a.position, b.position] = [b.position, a.position];
    const fix = await plan(deps, 'prelaunch');
    expect(fix.plan.ops.map((o) => o.type)).toEqual(['channels.reorder']);
    fake.bulkChannelPatches = [];
    await apply(deps, 'prelaunch', fix.plan.hash);
    expect(fake.bulkChannelPatches).toHaveLength(1);
    const sent = fake.bulkChannelPatches[0]!.map((e) => e.id);
    const bucket = CHANNELS.filter(
      (c) =>
        store.id(c.category) === a.parent_id &&
        c.stage === 'prelaunch' &&
        !c.archived &&
        c.kind !== 'voice' &&
        c.kind !== 'stage',
    );
    expect(sent.sort()).toEqual(bucket.map((c) => store.id(c.key)!).sort());
    expect((await plan(deps, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('rolls back legacy journal entries that stored parent_id for every channel', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    await apply(deps, 'prelaunch', p.hash);
    const before = fake.channels.map((c) => ({
      id: c.id,
      position: c.position,
      parent_id: c.parent_id ?? null,
    }));
    db.prepare(
      'INSERT INTO builder_runs (id, guild_id, stage, plan_hash, status, started_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('legacy-run', fake.guildId, 'prelaunch', 'x', 'succeeded', Date.now());
    db.prepare(
      'INSERT INTO builder_journal (run_id, seq, op, kind, key, discord_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      'legacy-run',
      1,
      'channels.reorder',
      'channel',
      'channels_order',
      null,
      JSON.stringify(before),
      '[]',
    );
    const res = await rollbackRun(db, deps.api, new ResourceStore(db, fake.guildId), 'legacy-run', logger);
    expect(res.failed).toEqual([]);
  });

  it('handles Discord 429 rate limits transparently', async () => {
    const { plan: p } = await plan(deps, 'prelaunch');
    fake.rateLimitNext = { fragment: '/roles', count: 2 };
    const { result } = await apply(deps, 'prelaunch', p.hash);
    expect(result.status).toBe('succeeded');
    expect(
      fake.requests.filter((r) => r.path.endsWith('/roles') && r.method === 'POST').length,
    ).toBeGreaterThan(5);
  });

  it('reports missing build permissions as a blocking error', async () => {
    fake.botRole().permissions = (1n << 10n).toString(); // ViewChannel only
    const { plan: p } = await plan(deps, 'prelaunch');
    expect(p.errors.join()).toMatch(/missing permissions/);
    await expect(apply(deps, 'prelaunch', p.hash)).rejects.toThrow(/blocking errors/);
  });

  it('leaves an unmanaged AutoMod rule occupying a singleton slot untouched', async () => {
    fake.automod.push({
      id: fake.id(),
      name: 'Owner spam rule',
      event_type: 1,
      trigger_type: 3,
      trigger_metadata: {},
      actions: [{ type: 1 }],
      enabled: true,
      exempt_roles: [],
      exempt_channels: [],
    });
    const { plan: p } = await plan(deps, 'prelaunch');
    expect(p.warnings.join()).toMatch(/Owner spam rule/);
    await apply(deps, 'prelaunch', p.hash);
    expect(fake.automod.find((r) => r.name === 'Owner spam rule')).toBeDefined();
  });
});
