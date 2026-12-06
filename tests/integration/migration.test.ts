/**
 * Production migration simulation: the server is first built with the original blueprint (snapshot of what runs in
 * production, including Discord's two default Polish channels and categories), then migrated to the restructured
 * Pre-Launch layout. Everything runs against the in-memory Discord REST fake; nothing touches a real server.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RestGuildApi, type RawChannel } from '../../src/builder/api.js';
import { antiNukeImpact } from '../../src/builder/report.js';
import { ResourceStore } from '../../src/builder/resources.js';
import { rollbackRun } from '../../src/builder/rollback.js';
import { apply, plan, type BuilderDeps } from '../../src/builder/service.js';
import { canView } from '../../src/builder/visibility.js';
import { openDb, type Db } from '../../src/core/db.js';
import { logger } from '../../src/core/logger.js';
import { BLUEPRINT_V1 } from '../fixtures/blueprint-v1/index.js';
import { FakeDiscord } from '../helpers/fakeDiscord.js';

const TOKEN = 'MTAwMDAwMDAwMDAwMDAwMDAw.GabcDE.abcdefghijklmnopqrstuvwxyz0123456789AB';
const REKEYS: [string, string][] = [
  ['find_cofounder', 'networking'],
  ['project_revival', 'marketplace'],
  ['support_tickets', 'support'],
  ['cat_events', 'cat_voice'],
  ['cat_reborn', 'cat_archive'],
];

describe('Pre-Launch restructure: migration of the live server', () => {
  let fake: FakeDiscord;
  let db: Db;
  let v1: BuilderDeps;
  let v2: BuilderDeps;
  let defaults: RawChannel[];
  let before: { channels: Map<string, string>; roles: string[]; channelIds: string[] };

  beforeEach(async () => {
    fake = new FakeDiscord();
    const base = await fake.start();
    db = openDb(':memory:');
    const dir = mkdtempSync(join(tmpdir(), 'reborn-migration-'));
    const common = {
      api: new RestGuildApi({ token: TOKEN, guildId: fake.guildId, apiBase: base }),
      db,
      guildId: fake.guildId,
      appId: fake.appId,
      logger,
      backupDir: join(dir, 'backups'),
      reportDir: join(dir, 'reports'),
    };
    v1 = { ...common, blueprint: BLUEPRINT_V1 };
    v2 = { ...common };

    // Discord's defaults, created with the server (Polish client), left untouched by the original build.
    const textCat = {
      id: fake.id(),
      type: 4,
      name: 'Kanały tekstowe',
      position: 0,
      permission_overwrites: [],
    };
    const voiceCat = {
      id: fake.id(),
      type: 4,
      name: 'Kanały głosowe',
      position: 1,
      permission_overwrites: [],
    };
    defaults = [
      textCat,
      voiceCat,
      {
        id: fake.id(),
        type: 0,
        name: 'ogólny',
        position: 0,
        parent_id: textCat.id,
        permission_overwrites: [],
      },
      {
        id: fake.id(),
        type: 2,
        name: 'Ogólny',
        position: 0,
        parent_id: voiceCat.id,
        permission_overwrites: [],
      },
    ];
    fake.channels.push(...defaults.map((c) => ({ ...c })));

    const first = await plan(v1, 'prelaunch');
    const run = await apply(v1, 'prelaunch', first.plan.hash);
    expect(run.result.status).toBe('succeeded');
    expect((await plan(v1, 'prelaunch')).plan.ops).toEqual([]);
    const store = new ResourceStore(db, fake.guildId);
    before = {
      channels: new Map(
        [...store.all()].filter(([, r]) => r.kind !== 'message').map(([k, r]) => [k, r.discord_id]),
      ),
      roles: fake.roles.map((r) => r.id).sort(),
      channelIds: fake.channels.map((c) => c.id).sort(),
    };
    // Member data that must survive untouched.
    db.prepare(
      "INSERT INTO tickets (guild_id, opener_id, type, subject, status, created_at) VALUES (?, 'u1', 'general', 'Help', 'open', ?)",
    ).run(fake.guildId, Date.now());
    fake.bulkChannelPatches = [];
  });

  afterEach(async () => {
    await fake.stop();
  });

  const live = (id: string | undefined) => fake.channels.find((c) => c.id === id);

  /** Visibility from the fake's real state (actual ids, overwrites and role permissions). */
  function visibleTo(roleKeys: string[], opts: { withDefaults?: boolean } = {}): string[] {
    const store = new ResourceStore(db, fake.guildId);
    const rolePerms = new Map(fake.roles.map((r) => [r.id, BigInt(r.permissions)]));
    const ids = roleKeys.map((k) => store.id(k)!);
    return fake.channels
      .filter((c) => opts.withDefaults || !defaults.some((d) => d.id === c.id))
      .filter((c) => c.type !== 4 && canView(fake.guildId, rolePerms, ids, c.permission_overwrites ?? []))
      .map((c) => c.name);
  }

  it('reuses every existing channel and role: no create, no delete, same ids', async () => {
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.errors).toEqual([]);
    const types = p.ops.map((o) => o.type);
    for (const t of ['channel.create', 'channel.delete', 'role.create', 'role.delete', 'automod.delete'])
      expect(types).not.toContain(t);
    expect(p.ops.filter((o) => o.type === 'resource.rekey').map((o) => [o.meta?.from, o.key])).toEqual(
      expect.arrayContaining(REKEYS),
    );
    const impact = antiNukeImpact(p);
    expect(impact['Channel/category create']).toBe(0);
    expect(impact['Channel/category delete']).toBe(0);
    expect(impact['Role create']).toBe(0);
    expect(impact['Role delete']).toBe(0);

    const { result } = await apply(v2, 'prelaunch', p.hash, { throttleMs: 1 });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe('succeeded');

    // Discord ids are preserved: channels, categories and roles.
    expect(fake.channels.map((c) => c.id).sort()).toEqual(before.channelIds);
    expect(fake.roles.map((r) => r.id).sort()).toEqual(before.roles);
    const store = new ResourceStore(db, fake.guildId);
    for (const [from, to] of REKEYS) {
      expect(store.id(to)).toBe(before.channels.get(from));
      expect(store.get(from)).toBeUndefined();
    }
    for (const [key, id] of before.channels) {
      const now = REKEYS.find(([f]) => f === key)?.[1] ?? key;
      expect(store.id(now)).toBe(id);
    }
    // parent_id fix still honoured: bulk position updates never carry parent_id.
    for (const body of fake.bulkChannelPatches)
      for (const e of body) expect(e).not.toHaveProperty('parent_id');
    // Member data untouched.
    expect((db.prepare('SELECT COUNT(*) AS n FROM tickets').get() as { n: number }).n).toBe(1);
    // Idempotent afterwards.
    expect((await plan(v2, 'prelaunch')).plan.ops).toEqual([]);
  });

  it('produces the 13-channel layout and hides retired channels in the archive', async () => {
    const { plan: p } = await plan(v2, 'prelaunch');
    await apply(v2, 'prelaunch', p.hash);
    const store = new ResourceStore(db, fake.guildId);

    expect(visibleTo([])).toEqual(['👋・welcome', '📜・rules', '📢・announcements']);
    const verified = visibleTo(['verified']);
    expect(verified).toHaveLength(13);
    expect(verified.sort()).toEqual(
      [
        '👋・welcome',
        '📜・rules',
        '📢・announcements',
        '🎭・choose-roles',
        '💬・general',
        '👤・introductions',
        '🌐・web3-talk',
        '🚀・project-showcase',
        '🤝・networking',
        '♻️・marketplace',
        '💡・feedback',
        '🎫・support',
        '🔊 Community Lounge',
      ].sort(),
    );
    // Interest roles add nothing; Bump Reminder adds exactly the bump channel.
    expect(visibleTo(['verified', 'developer', 'buyer', 'seller', 'founder_builder'])).toHaveLength(13);
    expect(visibleTo(['verified', 'bump_reminder']).filter((n) => !verified.includes(n))).toEqual([
      '🔔・bump',
    ]);

    // Staff keep every log channel, including Wick's.
    const admin = visibleTo(['verified', 'admin']);
    for (const n of ['wick-log', 'bot-status', 'mod-log', 'ticket-log', 'automod-log', 'member-log'])
      expect(admin).toContain(n);
    // Archived channels: under ARCHIVE (the former REBORN category), hidden from members, readable by staff.
    const archive = store.id('cat_archive')!;
    expect(archive).toBe(before.channels.get('cat_reborn'));
    for (const key of ['about', 'roadmap', 'dev_updates', 'feature_requests', 'off_topic', 'faq', 'events']) {
      const ch = live(store.id(key))!;
      expect(ch.parent_id).toBe(archive);
      expect(verified).not.toContain(ch.name);
      expect(admin).toContain(ch.name);
    }
    // The empty MARKETPLACE category is kept but hidden; nothing was deleted.
    const legacy = live(store.id('cat_marketplace'))!;
    expect(legacy.name).toBe('LEGACY — EMPTY');
    expect(fake.channels.filter((c) => c.parent_id === legacy.id)).toHaveLength(0);
  });

  it('edits the existing panels in place and keeps old panels as history', async () => {
    const storeBefore = new ResourceStore(db, fake.guildId);
    const panelIds = Object.fromEntries(
      ['msg_welcome', 'msg_rules', 'msg_roles', 'msg_tickets', 'msg_bump'].map((k) => [k, storeBefore.id(k)]),
    );
    const aboutId = storeBefore.id('msg_about');
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.ops.filter((o) => o.type === 'message.create')).toEqual([]);
    await apply(v2, 'prelaunch', p.hash);
    const store = new ResourceStore(db, fake.guildId);
    for (const [k, id] of Object.entries(panelIds)) expect(store.id(k)).toBe(id);
    const all = [...fake.messages.values()].flat();
    const welcome = all.find((m) => m.id === panelIds.msg_welcome)!;
    expect((welcome.embeds as { title?: string }[]).map((e) => e.title)).toEqual([
      'Welcome to REBORN',
      'About REBORN',
      'Roadmap',
    ]);
    const support = all.find((m) => m.id === panelIds.msg_tickets)!;
    const ids = (support.components as { components: { custom_id?: string }[] }[]).flatMap((r) =>
      r.components.map((c) => c.custom_id),
    );
    expect(ids).toEqual(['ticket:open', 'report:open', 'support:faq']);
    // The old About panel still exists (archived channel history) and is no longer managed or pruned.
    expect(all.some((m) => m.id === aboutId)).toBe(true);
    expect(p.warnings.join('\n')).not.toMatch(/msg_about/);
  });

  it('only proposes cleaning up Discord default channels, and archives them on explicit opt-in', async () => {
    const { plan: p } = await plan(v2, 'prelaunch');
    expect(p.proposals.filter((l) => /Discord default/.test(l))).toHaveLength(4);
    expect(p.ops.filter((o) => o.type === 'channel.archive')).toEqual([]);
    await apply(v2, 'prelaunch', p.hash);
    for (const d of defaults) {
      expect(live(d.id)!.name).toBe(d.name);
      expect(live(d.id)!.parent_id ?? null).toBe(d.parent_id ?? null);
    }
    // Until the owner opts in, Discord's defaults stay visible to everyone (they were created without restrictions).
    expect(visibleTo([], { withDefaults: true })).toEqual(expect.arrayContaining(['ogólny', 'Ogólny']));

    const opt = await plan(v2, 'prelaunch', { archiveDefaults: true });
    expect(opt.plan.ops.map((o) => o.type)).toEqual(Array(4).fill('channel.archive'));
    expect(opt.plan.ops.some((o) => o.destructive)).toBe(false);
    await apply(v2, 'prelaunch', opt.plan.hash, { archiveDefaults: true });
    const archive = new ResourceStore(db, fake.guildId).id('cat_archive');
    for (const d of defaults) {
      expect(live(d.id)).toBeDefined(); // never deleted
      if (d.type !== 4) expect(live(d.id)!.parent_id).toBe(archive);
    }
    expect(visibleTo([], { withDefaults: true })).toEqual(['👋・welcome', '📜・rules', '📢・announcements']);
    expect(visibleTo(['verified'], { withDefaults: true })).toHaveLength(13);
    expect(visibleTo(['verified', 'admin'], { withDefaults: true })).toEqual(
      expect.arrayContaining(['ogólny', 'Ogólny']),
    );
    expect((await plan(v2, 'prelaunch', { archiveDefaults: true })).plan.ops).toEqual([]);
  });

  it('rolls the whole migration back to the original layout', async () => {
    const { plan: p } = await plan(v2, 'prelaunch');
    const { result } = await apply(v2, 'prelaunch', p.hash);
    const res = await rollbackRun(db, v2.api, new ResourceStore(db, fake.guildId), result.runId, logger);
    expect(res.failed).toEqual([]);
    const store = new ResourceStore(db, fake.guildId);
    for (const [from, to] of REKEYS) {
      expect(store.id(from)).toBe(before.channels.get(from));
      expect(store.get(to)).toBeUndefined();
    }
    expect(fake.channels.map((c) => c.id).sort()).toEqual(before.channelIds);
    // The original blueprint sees its server again: nothing to create, rename or move.
    const back = await plan(v1, 'prelaunch');
    expect(back.plan.ops.map((o) => o.summary)).toEqual([]);
  });
});
