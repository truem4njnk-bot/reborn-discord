import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { defaultConfig } from '../../src/bot/config.js';
import { hasLevel } from '../../src/bot/core/guards.js';
import type { BotModule } from '../../src/bot/core/registry.js';
import { InteractionRouter, UserError } from '../../src/bot/core/router.js';
import { castVote, voteTotals } from '../../src/bot/modules/engagement.js';
import { monitorExternalBots } from '../../src/bot/modules/externalBots.js';
import { runBumpReminders, runWeeklyReport, shouldCleanBumpMessage } from '../../src/bot/modules/growth.js';
import { allCommandData, MODULES } from '../../src/bot/modules/index.js';
import { submissionBlockReason } from '../../src/bot/modules/marketplace.js';
import { evaluateMessage, warnAndEscalate } from '../../src/bot/modules/moderation.js';
import { SpamTracker } from '../../src/bot/lib/spam.js';
import { kvSet } from '../../src/core/db.js';
import { GUILD, testContext } from '../helpers/ctx.js';

function fakeInteraction(opts: {
  perms?: bigint;
  guildId?: string;
  kind?: 'slash' | 'button';
  name?: string;
  customId?: string;
}) {
  const replies: string[] = [];
  const base = {
    type: 2,
    guildId: opts.guildId ?? GUILD,
    user: { id: '500000000000000001' },
    memberPermissions: new PermissionsBitField(opts.perms ?? 0n),
    inGuild: () => true,
    isRepliable: () => true,
    isAutocomplete: () => false,
    isChatInputCommand: () => opts.kind !== 'button',
    isMessageContextMenuCommand: () => false,
    isUserContextMenuCommand: () => false,
    isButton: () => opts.kind === 'button',
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    commandName: opts.name ?? 'secret',
    customId: opts.customId ?? '',
    deferred: false,
    replied: false,
    reply: vi.fn(async (p: { content: string }) => void replies.push(p.content)),
    followUp: vi.fn(async (p: { content: string }) => void replies.push(p.content)),
  };
  return { i: base as never, replies };
}

describe('InteractionRouter permission enforcement', () => {
  const executed = vi.fn();
  const handled = vi.fn();
  const mod: BotModule = {
    name: 'test',
    commands: [
      {
        name: 'secret',
        level: 'admin',
        data: { name: 'secret', description: 'x' } as never,
        execute: async () => void executed(),
      },
      {
        name: 'boom',
        level: 'member',
        data: { name: 'boom', description: 'x' } as never,
        execute: async () => {
          throw new Error('database password leaked in stack');
        },
      },
      {
        name: 'user-error',
        level: 'member',
        data: { name: 'user-error', description: 'x' } as never,
        execute: async () => {
          throw new UserError('Friendly message');
        },
      },
    ],
    components: [
      { prefix: 'ticket:close', level: 'member', handle: async (_i, a) => void handled('close', a) },
      {
        prefix: 'ticket:closeconfirm',
        level: 'moderator',
        handle: async (_i, a) => void handled('confirm', a),
      },
    ],
  };
  const router = new InteractionRouter([mod]);

  it('blocks admin commands for members, using real permissions', async () => {
    const { i, replies } = fakeInteraction({ perms: PermissionFlagsBits.SendMessages });
    await router.handle(i, testContext());
    expect(executed).not.toHaveBeenCalled();
    expect(replies[0]).toMatch(/permission/);
  });

  it('allows admin commands with Manage Server', async () => {
    const { i } = fakeInteraction({ perms: PermissionFlagsBits.ManageGuild });
    await router.handle(i, testContext());
    expect(executed).toHaveBeenCalledTimes(1);
  });

  it('refuses interactions from other guilds', async () => {
    const { i, replies } = fakeInteraction({
      perms: PermissionFlagsBits.Administrator,
      guildId: '999999999999999999',
    });
    await router.handle(i, testContext());
    expect(replies[0]).toMatch(/official REBORN server/);
  });

  it('hides internal errors but shows user errors', async () => {
    const ctx = testContext();
    const a = fakeInteraction({ name: 'boom' });
    await router.handle(a.i, ctx);
    expect(a.replies[0]).not.toMatch(/password/);
    expect(ctx.metrics.errors).toBe(1);
    const b = fakeInteraction({ name: 'user-error' });
    await router.handle(b.i, ctx);
    expect(b.replies[0]).toBe('Friendly message');
  });

  it('routes components by longest prefix and enforces component levels', async () => {
    const ctx = testContext();
    await router.handle(fakeInteraction({ kind: 'button', customId: 'ticket:close' }).i, ctx);
    expect(handled).toHaveBeenLastCalledWith('close', []);
    const denied = fakeInteraction({ kind: 'button', customId: 'ticket:closeconfirm' });
    await router.handle(denied.i, ctx);
    expect(denied.replies[0]).toMatch(/permission/);
    await router.handle(
      fakeInteraction({
        kind: 'button',
        customId: 'ticket:closeconfirm:7',
        perms: PermissionFlagsBits.ModerateMembers,
      }).i,
      ctx,
    );
    expect(handled).toHaveBeenLastCalledWith('confirm', ['7']);
  });

  it('maps access levels to permissions', () => {
    const mk = (p: bigint) => fakeInteraction({ perms: p }).i;
    expect(hasLevel(mk(PermissionFlagsBits.ManageEvents), 'community')).toBe(true);
    expect(hasLevel(mk(PermissionFlagsBits.ManageEvents), 'moderator')).toBe(false);
    expect(hasLevel(mk(PermissionFlagsBits.ModerateMembers), 'admin')).toBe(false);
    expect(hasLevel(mk(PermissionFlagsBits.Administrator), 'admin')).toBe(true);
  });
});

describe('slash command definitions', () => {
  const data = allCommandData() as {
    name: string;
    description?: string;
    type?: number;
    default_member_permissions?: string | null;
  }[];
  it('includes every required command', () => {
    const names = data.map((d) => d.name);
    for (const n of [
      'setup',
      'config',
      'announce',
      'ticket',
      'suggest',
      'report',
      'verify',
      'stats',
      'health',
      'backup',
      'help',
      'bots',
      'growth',
    ])
      expect(names).toContain(n);
  });
  it('has unique, valid names within Discord limits', () => {
    const names = data.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeLessThanOrEqual(100);
    for (const d of data) {
      if (d.type === 3 || d.type === 2) continue;
      expect(d.name).toMatch(/^[a-z0-9_-]{1,32}$/);
      expect((d.description ?? '').length).toBeLessThanOrEqual(100);
    }
  });
  it('hides staff commands by default and enforces level server-side', () => {
    for (const m of MODULES)
      for (const c of m.commands ?? [])
        if (c.level !== 'member')
          expect((c.data as { default_member_permissions?: string }).default_member_permissions).toBeTruthy();
  });
});

describe('automatic moderation decisions', () => {
  const cfg = defaultConfig().moderation;
  const base = {
    mentionCount: 0,
    memberJoinedAt: 0,
    userId: 'u',
    channelId: 'c',
    now: 10 * 86_400_000,
    ownInviteCodes: new Set(['reborn']),
  };
  it('removes foreign invites but allows our own', () => {
    expect(evaluateMessage({ ...base, content: 'join discord.gg/other' }, cfg, new SpamTracker())?.rule).toBe(
      'invite',
    );
    expect(
      evaluateMessage({ ...base, content: 'invite friends: discord.gg/reborn' }, cfg, new SpamTracker()),
    ).toBeNull();
  });
  it('blocks phishing, restricts unknown links for brand-new members only', () => {
    expect(
      evaluateMessage({ ...base, content: 'claim https://discord-gift.ru/nitro' }, cfg, new SpamTracker())
        ?.rule,
    ).toBe('phishing');
    expect(
      evaluateMessage({ ...base, content: 'my site https://myproject.dev' }, cfg, new SpamTracker()),
    ).toBeNull();
    expect(
      evaluateMessage(
        { ...base, memberJoinedAt: base.now - 3_600_000, content: 'my site https://myproject.dev' },
        cfg,
        new SpamTracker(),
      )?.rule,
    ).toBe('link');
    expect(
      evaluateMessage(
        { ...base, memberJoinedAt: base.now - 3_600_000, content: 'repo https://github.com/me/x' },
        cfg,
        new SpamTracker(),
      ),
    ).toBeNull();
  });
  it('flags mention spam', () => {
    expect(evaluateMessage({ ...base, content: 'hey', mentionCount: 9 }, cfg, new SpamTracker())?.rule).toBe(
      'mentions',
    );
  });
});

describe('warnings and escalation', () => {
  it('times out only after the configured number of active warnings', async () => {
    const ctx = testContext();
    const timeout = vi.fn(async () => undefined);
    const member = { id: 'u1', guild: { id: GUILD }, moderatable: true, timeout } as never;
    const r1 = await warnAndEscalate(ctx, member, 'mod', 'spam', 'auto');
    const r2 = await warnAndEscalate(ctx, member, 'mod', 'spam', 'auto');
    expect(r1.timedOut || r2.timedOut).toBe(false);
    const r3 = await warnAndEscalate(ctx, member, 'mod', 'spam', 'auto');
    expect(r3).toMatchObject({ count: 3, timedOut: true });
    expect(timeout).toHaveBeenCalledWith(60 * 60_000, expect.stringContaining('3 active warnings'));
  });
});

describe('suggestion voting', () => {
  it('allows one vote per member with toggle and switch', () => {
    const ctx = testContext();
    expect(castVote(ctx, 1, 'a', 'up')).toBe('added');
    expect(castVote(ctx, 1, 'b', 'up')).toBe('added');
    expect(castVote(ctx, 1, 'a', 'down')).toBe('changed');
    expect(voteTotals(ctx, 1)).toEqual({ up: 1, down: 1 });
    expect(castVote(ctx, 1, 'b', 'up')).toBe('removed');
    expect(voteTotals(ctx, 1)).toEqual({ up: 0, down: 1 });
  });
});

describe('marketplace anti-scam gate', () => {
  function member(roles: string[], joinedDaysAgo: number, perms = 0n) {
    return {
      id: 'u',
      guild: { id: GUILD },
      joinedTimestamp: Date.now() - joinedDaysAgo * 86_400_000,
      roles: { cache: { has: (id: string) => roles.includes(id) } },
      permissions: new PermissionsBitField(perms),
    } as never;
  }
  it('requires the marketplace forum, launch stage for sell/buy, verification, Community Member and membership age', () => {
    const ctx = testContext();
    expect(submissionBlockReason(ctx, member([], 10), 'revive')).toMatch(/not set up/);
    ctx.resources.set('marketplace', 'channel', '1');
    ctx.resources.set('verified', 'role', 'R_VER');
    ctx.resources.set('community_member', 'role', 'R_CM');
    expect(submissionBlockReason(ctx, member(['R_VER', 'R_CM'], 10), 'sell')).toMatch(/public launch/);
    expect(submissionBlockReason(ctx, member([], 10), 'revive')).toMatch(/verify/);
    expect(submissionBlockReason(ctx, member(['R_VER'], 10), 'revive')).toMatch(/Community Member/);
    expect(submissionBlockReason(ctx, member(['R_VER', 'R_CM'], 1), 'revive')).toMatch(/at least 3 day/);
    expect(submissionBlockReason(ctx, member(['R_VER', 'R_CM'], 10), 'revive')).toBeNull();
    expect(
      submissionBlockReason(ctx, member([], 0, PermissionFlagsBits.ManageMessages), 'revive'),
    ).toBeNull();
    // Public launch opens selling and buying in the same forum.
    kvSet(ctx.db, `stage:${GUILD}`, 'launch');
    expect(submissionBlockReason(ctx, member(['R_VER', 'R_CM'], 10), 'sell')).toBeNull();
    expect(submissionBlockReason(ctx, member(['R_VER', 'R_CM'], 10), 'buy')).toBeNull();
  });
});

describe('DISBOARD reminders', () => {
  function ctxWithChannel() {
    const sent: { content?: string; allowedMentions?: { roles?: string[] } }[] = [];
    const channel = {
      isSendable: () => true,
      send: vi.fn(async (p: (typeof sent)[number]) => void sent.push(p)),
    };
    const ctx = testContext({
      client: { user: { id: 'bot' }, channels: { fetch: async () => channel } } as never,
    });
    ctx.resources.set('bump', 'channel', 'C_BUMP');
    ctx.resources.set('bump_reminder', 'role', 'R_BUMP');
    return { ctx, sent };
  }
  it('pings only the opt-in role, once, after the cooldown', async () => {
    const { ctx, sent } = ctxWithChannel();
    const now = Date.now();
    const ins = ctx.db.prepare(
      'INSERT INTO bumps (guild_id, user_id, channel_id, message_id, bumped_at, reminder_due_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    ins.run(GUILD, 'u', 'C', 'm1', now - 3 * 3_600_000, now - 3_600_000);
    ins.run(GUILD, 'u', 'C', 'm2', now - 1_000, now + 7_199_000);
    expect(await runBumpReminders(ctx)).toBe(0); // latest bump still cooling down; old one superseded
    ctx.db.prepare("UPDATE bumps SET reminder_due_at = ? WHERE message_id = 'm2'").run(now - 1);
    expect(await runBumpReminders(ctx)).toBe(1);
    expect(await runBumpReminders(ctx)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.content).toBe('<@&R_BUMP>');
    expect(sent[0]!.allowedMentions).toEqual({ roles: ['R_BUMP'] });
  });
});

describe('#bump hygiene', () => {
  it('removes member chat but keeps bot replies, command replies and staff messages', () => {
    const base = { authorBot: false, isCommandReply: false, channelId: 'B', isStaff: false };
    expect(shouldCleanBumpMessage(base, 'B')).toBe(true);
    expect(shouldCleanBumpMessage({ ...base, authorBot: true }, 'B')).toBe(false);
    expect(shouldCleanBumpMessage({ ...base, isCommandReply: true }, 'B')).toBe(false);
    expect(shouldCleanBumpMessage({ ...base, isStaff: true }, 'B')).toBe(false);
    expect(shouldCleanBumpMessage({ ...base, channelId: 'other' }, 'B')).toBe(false);
    expect(shouldCleanBumpMessage(base, undefined)).toBe(false);
  });
});

describe('weekly growth report', () => {
  it('runs on Monday after 09:00 UTC, once per week', async () => {
    const ctx = testContext();
    const monday = Date.UTC(2026, 11, 7, 10);
    expect(await runWeeklyReport(ctx, Date.UTC(2026, 11, 8, 10))).toBe(false);
    expect(await runWeeklyReport(ctx, monday)).toBe(true);
    expect(await runWeeklyReport(ctx, monday + 3_600_000)).toBe(false);
    expect(ctx.sent.filter((s) => s.key === 'growth_reports')).toHaveLength(1);
    kvSet(ctx.db, `weeklyReport:${GUILD}`, String(monday - 7 * 86_400_000));
  });
});

describe('external bot monitoring', () => {
  it('assigns the scoped integration role and alerts only on state changes', async () => {
    const added: string[] = [];
    const members = new Map<string, unknown>();
    const wick = {
      roles: {
        cache: { has: (id: string) => added.includes(id) },
        add: async (id: string) => void added.push(id),
      },
      permissions: new PermissionsBitField(PermissionFlagsBits.BanMembers),
      presence: null,
    };
    members.set('536991182035746816', wick);
    const guild = {
      id: GUILD,
      members: {
        fetch: async ({ user }: { user: string }) =>
          members.has(user) ? members.get(user) : Promise.reject(new Error('Unknown Member')),
      },
    };
    const ctx = testContext({ client: { guilds: { fetch: async () => guild } } as never });
    ctx.resources.set('int_wick', 'role', 'R_WICK');
    const first = await monitorExternalBots(ctx);
    expect(first.find((b) => b.key === 'wick')).toMatchObject({
      present: true,
      integrationRole: 'assigned',
      administrator: false,
    });
    expect(first.find((b) => b.key === 'disboard')?.present).toBe(false);
    expect(added).toEqual(['R_WICK']);
    expect(ctx.sent).toHaveLength(0); // first observation: baseline only
    members.delete('536991182035746816');
    await monitorExternalBots(ctx);
    expect(ctx.sent.map((s) => (s.payload as { data: { title: string } }).data.title)).toEqual([
      'Wick: removed from server',
    ]);
    await monitorExternalBots(ctx);
    expect(ctx.sent).toHaveLength(1);
  });
});
