import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Invite,
  type Message,
  type PartialGuildMember,
} from 'discord.js';
import { DISBOARD_BUMP_COOLDOWN_MS, DISBOARD_LISTING } from '../../config/externalBots.js';
import { kvGet, kvSet } from '../../core/db.js';
import type { BotContext } from '../core/context.js';
import { isStaffMember } from '../core/guards.js';
import { brandEmbed, logEmbed, sanitize } from '../core/embeds.js';
import {
  bumpDaily,
  channelId,
  recordEvent,
  requireChannelId,
  roleId,
  setDailyMemberCount,
  str,
  upsertMember,
} from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { buildGrowthReport, crossedMilestones, pct, type GrowthReport } from '../lib/analytics.js';
import { detectBump } from '../lib/disboard.js';
import { attributeJoin, type InviteSnapshot } from '../lib/invites.js';
import { discordTimestamp } from '../lib/time.js';
import { raidDetector } from './moderation.js';

const inviteCache = new Map<string, InviteSnapshot>();
let vanityUses = 0;
let inviteTrackingAvailable = false;

function storeInvite(ctx: BotContext, guildId: string, inv: Invite) {
  ctx.db
    .prepare(
      `INSERT INTO invites (guild_id, code, inviter_id, channel_id, uses, max_uses, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, code) DO UPDATE SET uses = excluded.uses, inviter_id = excluded.inviter_id, deleted_at = NULL`,
    )
    .run(
      guildId,
      inv.code,
      inv.inviterId ?? null,
      inv.channelId ?? null,
      inv.uses ?? 0,
      inv.maxUses ?? null,
      inv.createdTimestamp ?? Date.now(),
    );
}

export async function refreshInvites(ctx: BotContext, guild: Guild): Promise<InviteSnapshot[] | null> {
  try {
    const invites = await guild.invites.fetch({ cache: false });
    const list = [...invites.values()].map((inv) => {
      storeInvite(ctx, guild.id, inv);
      return { code: inv.code, uses: inv.uses ?? 0, inviterId: inv.inviterId, maxUses: inv.maxUses };
    });
    inviteTrackingAvailable = true;
    return list;
  } catch (err) {
    if (inviteTrackingAvailable || inviteCache.size === 0)
      ctx.logger.warn(
        { err: (err as Error).message },
        'invite tracking unavailable (needs Manage Server permission)',
      );
    inviteTrackingAvailable = false;
    return null;
  }
}

async function fetchVanityUses(guild: Guild): Promise<number | null> {
  if (!guild.features.includes('VANITY_URL')) return null;
  try {
    return (await guild.fetchVanityData()).uses;
  } catch {
    return null;
  }
}

async function primeInviteCache(ctx: BotContext, guild: Guild) {
  const list = await refreshInvites(ctx, guild);
  inviteCache.clear();
  for (const s of list ?? []) inviteCache.set(s.code, s);
  vanityUses = (await fetchVanityUses(guild)) ?? 0;
}

async function onJoin(ctx: BotContext, member: GuildMember) {
  if (member.guild.id !== ctx.env.DISCORD_GUILD_ID || member.user.bot) return;
  const guild = member.guild;
  const now = Date.now();
  const cfg = ctx.config.get(guild.id);

  // Anti-raid: join-rate detection, optional automatic verification lockdown.
  if (cfg.moderation.antiRaid.enabled) {
    const r = raidDetector.recordJoin(now, cfg.moderation.antiRaid);
    if (r.started) {
      if (cfg.moderation.antiRaid.autoLockdown && !cfg.verification.raidLockdown) {
        cfg.verification.raidLockdown = true;
        ctx.config.save(guild.id, cfg);
      }
      const mod = roleId(ctx, 'moderator');
      await ctx.logs.send('mod_queue', {
        content: mod ? `<@&${mod}> possible raid detected` : 'Possible raid detected',
        allowedMentions: { roles: mod ? [mod] : [] },
        embeds: [
          logEmbed('Possible raid', [
            ['Joins', `${r.count} in ${cfg.moderation.antiRaid.windowSeconds}s`],
            [
              'Verification',
              cfg.moderation.antiRaid.autoLockdown ? 'Paused automatically (raid lockdown)' : 'Unchanged',
            ],
            ['Lift lockdown', '`/config set key:verification.raidLockdown value:false`'],
          ]),
        ],
      });
    }
  }

  // Invite attribution (inference: Discord does not expose the invite used).
  let attribution: ReturnType<typeof attributeJoin> = { code: null, source: 'unknown', ambiguous: false };
  const after = await refreshInvites(ctx, guild);
  if (after) {
    const vanityAfter = await fetchVanityUses(guild);
    attribution = attributeJoin(
      new Map(inviteCache),
      after,
      vanityAfter !== null ? { before: vanityUses, after: vanityAfter } : undefined,
    );
    inviteCache.clear();
    for (const s of after) inviteCache.set(s.code, s);
    if (vanityAfter !== null) vanityUses = vanityAfter;
  }
  upsertMember(ctx.db, guild.id, member.id, {
    joined_at: now,
    left_at: null,
    invite_code: attribution.code,
    inviter_id: attribution.inviterId ?? null,
  });
  recordEvent(ctx.db, guild.id, member.id, 'join', {
    source: attribution.source,
    code: attribution.code,
    ambiguous: attribution.ambiguous,
  });
  bumpDaily(ctx.db, guild.id, 'joins');
  const label = attribution.code
    ? (
        ctx.db
          .prepare('SELECT label FROM invites WHERE guild_id = ? AND code = ?')
          .get(guild.id, attribution.code) as { label: string | null } | undefined
      )?.label
    : null;
  const ageDays = Math.floor((now - member.user.createdTimestamp) / 86_400_000);
  await ctx.logs.send(
    'member_log',
    logEmbed('Member joined', [
      ['Member', `<@${member.id}> (${member.id})`],
      [
        'Account created',
        `${discordTimestamp(member.user.createdTimestamp, 'R')}${ageDays < 7 ? ' · new account' : ''}`,
      ],
      [
        'Source',
        attribution.source === 'unknown'
          ? inviteTrackingAvailable
            ? 'Unknown (Discovery, vanity without counter, or simultaneous joins)'
            : 'Invite tracking disabled'
          : `${label ? `${label} · ` : ''}${attribution.code}${attribution.ambiguous ? ' (ambiguous)' : ''}${attribution.inviterId ? ` · invited by <@${attribution.inviterId}>` : ''}`,
      ],
      ['Members', String(guild.memberCount)],
    ]),
  );
  await checkMilestones(ctx, guild);
}

async function onLeave(ctx: BotContext, member: GuildMember | PartialGuildMember) {
  if (member.guild.id !== ctx.env.DISCORD_GUILD_ID || member.user?.bot) return;
  upsertMember(ctx.db, member.guild.id, member.id, { left_at: Date.now() });
  recordEvent(ctx.db, member.guild.id, member.id, 'leave');
  bumpDaily(ctx.db, member.guild.id, 'leaves');
  const row = ctx.db
    .prepare('SELECT joined_at FROM members WHERE guild_id = ? AND user_id = ?')
    .get(member.guild.id, member.id) as { joined_at: number | null } | undefined;
  await ctx.logs.send(
    'member_log',
    logEmbed('Member left', [
      ['Member', `<@${member.id}> (${member.id})`],
      ['Joined', row?.joined_at ? discordTimestamp(row.joined_at, 'R') : 'Unknown'],
      ['Members', String(member.guild.memberCount)],
    ]),
  );
}

export async function checkMilestones(ctx: BotContext, guild: Guild) {
  const cfg = ctx.config.get(guild.id).growth;
  const reached = new Set(
    (
      ctx.db
        .prepare("SELECT value FROM milestones WHERE guild_id = ? AND kind = 'members'")
        .all(guild.id) as { value: number }[]
    ).map((r) => r.value),
  );
  const crossed = crossedMilestones(0, guild.memberCount, cfg.milestones, reached);
  for (const m of crossed) {
    ctx.db
      .prepare(
        "INSERT OR IGNORE INTO milestones (guild_id, kind, value, reached_at) VALUES (?, 'members', ?, ?)",
      )
      .run(guild.id, m, Date.now());
    await ctx.logs.send(
      'growth_reports',
      logEmbed('Milestone reached', [['Members', m.toLocaleString('en-US')]]),
    );
    // Only announce the highest milestone crossed at once (avoids a burst after a fresh install).
    if (cfg.announceMilestones && m === crossed.at(-1) && reached.size > 0) {
      const general = channelId(ctx, 'general');
      const ch = general ? await ctx.client.channels.fetch(general).catch(() => null) : null;
      if (ch?.isSendable())
        await ch.send({
          embeds: [
            brandEmbed(
              `${m.toLocaleString('en-US')} members`,
              `REBORN just passed ${m.toLocaleString('en-US')} members. Thank you for building this community with us.`,
            ),
          ],
        });
    }
  }
}

// ── DISBOARD ────────────────────────────────────────────────────────────────────────────────────────────────────
/** #bump is for commands only: plain chat from members is removed quietly (staff and bots excepted). */
export function shouldCleanBumpMessage(
  message: { authorBot: boolean; isCommandReply: boolean; channelId: string; isStaff: boolean },
  bumpChannelId: string | undefined,
): boolean {
  return (
    Boolean(bumpChannelId) &&
    message.channelId === bumpChannelId &&
    !message.authorBot &&
    !message.isCommandReply &&
    !message.isStaff
  );
}

async function onDisboardMessage(ctx: BotContext, message: Message) {
  if (!message.inGuild() || message.guildId !== ctx.env.DISCORD_GUILD_ID) return;
  const cfg = ctx.config.get(message.guildId);
  if (
    shouldCleanBumpMessage(
      {
        authorBot: message.author.bot,
        isCommandReply: Boolean(message.interactionMetadata),
        channelId: message.channelId,
        isStaff: isStaffMember(message.member),
      },
      channelId(ctx, 'bump'),
    )
  ) {
    await message.delete().catch(() => undefined);
    return;
  }
  if (message.author.id !== cfg.externalBots.ids.disboard) return;
  const legacy = (
    message as unknown as { interaction?: { commandName?: string; user?: { id: string } } | null }
  ).interaction;
  const res = detectBump(
    {
      authorId: message.author.id,
      content: message.content,
      embeds: message.embeds.map((e) => ({ title: e.title, description: e.description })),
      interactionUserId: message.interactionMetadata?.user?.id ?? legacy?.user?.id ?? null,
      interactionName: legacy?.commandName ?? null,
    },
    cfg.externalBots.ids.disboard,
  );
  if (!res.success) return;
  const now = Date.now();
  const inserted = ctx.db
    .prepare(
      'INSERT OR IGNORE INTO bumps (guild_id, user_id, channel_id, message_id, bumped_at, reminder_due_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(message.guildId, res.userId, message.channelId, message.id, now, now + DISBOARD_BUMP_COOLDOWN_MS);
  if (!inserted.changes) return;
  ctx.db
    .prepare('UPDATE external_bots SET last_seen_at = ? WHERE guild_id = ? AND bot_key = ?')
    .run(now, message.guildId, 'disboard');
  if (message.channel.isSendable())
    await message.channel
      .send({
        embeds: [
          brandEmbed(
            undefined,
            `Thanks${res.userId ? ` <@${res.userId}>` : ''}. Next bump available ${discordTimestamp(now + DISBOARD_BUMP_COOLDOWN_MS, 'R')}.`,
          ),
        ],
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
}

export async function runBumpReminders(ctx: BotContext): Promise<number> {
  const guildId = ctx.env.DISCORD_GUILD_ID;
  const latest = ctx.db
    .prepare('SELECT * FROM bumps WHERE guild_id = ? ORDER BY bumped_at DESC LIMIT 1')
    .get(guildId) as { id: number; reminder_due_at: number; reminded_at: number | null } | undefined;
  // Older bumps never trigger reminders once superseded.
  ctx.db
    .prepare('UPDATE bumps SET reminded_at = ? WHERE guild_id = ? AND reminded_at IS NULL AND id != ?')
    .run(Date.now(), guildId, latest?.id ?? -1);
  if (!latest || latest.reminded_at || latest.reminder_due_at > Date.now()) return 0;
  ctx.db.prepare('UPDATE bumps SET reminded_at = ? WHERE id = ?').run(Date.now(), latest.id);
  if (!ctx.config.get(guildId).growth.bumpReminders) return 0;
  const bump = channelId(ctx, 'bump');
  const ch = bump ? await ctx.client.channels.fetch(bump).catch(() => null) : null;
  if (!ch?.isSendable()) return 0;
  const role = roleId(ctx, 'bump_reminder');
  await ch.send({
    content: role ? `<@&${role}>` : undefined,
    allowedMentions: { roles: role ? [role] : [] },
    embeds: [
      brandEmbed(
        'Bump available',
        'The next DISBOARD bump is available. Type `/bump` and choose the DISBOARD command.',
      ),
    ],
  });
  return 1;
}

export function bumpStats(ctx: BotContext, guildId: string) {
  const since = (days: number) =>
    (
      ctx.db
        .prepare('SELECT COUNT(*) AS n FROM bumps WHERE guild_id = ? AND bumped_at > ?')
        .get(guildId, Date.now() - days * 86_400_000) as { n: number }
    ).n;
  const last = ctx.db
    .prepare('SELECT bumped_at, user_id FROM bumps WHERE guild_id = ? ORDER BY bumped_at DESC LIMIT 1')
    .get(guildId) as { bumped_at: number; user_id: string | null } | undefined;
  const total = (
    ctx.db.prepare('SELECT COUNT(*) AS n FROM bumps WHERE guild_id = ?').get(guildId) as { n: number }
  ).n;
  return { last7: since(7), last30: since(30), total, last };
}

// ── Reports ─────────────────────────────────────────────────────────────────────────────────────────────────────
export function reportEmbed(r: GrowthReport) {
  return brandEmbed(`Community growth · last ${r.periodDays} days`)
    .addFields(
      {
        name: 'Members',
        value: `${r.memberCountStart ?? 'n/a'} → ${r.memberCountEnd ?? 'n/a'}`,
        inline: true,
      },
      {
        name: 'Joins / leaves',
        value: `${r.joins} / ${r.leaves} (net ${r.netGrowth >= 0 ? '+' : ''}${r.netGrowth})`,
        inline: true,
      },
      { name: 'Verified', value: `${r.verifications} (${pct(r.verificationRate)} of joins)`, inline: true },
      {
        name: '7-day retention',
        value: `${pct(r.retention7d)} (cohort ${r.retentionCohortSize})`,
        inline: true,
      },
      { name: 'Active members', value: String(r.activeMembers), inline: true },
      { name: 'Messages', value: String(r.messages), inline: true },
      { name: 'DISBOARD bumps', value: String(r.bumps), inline: true },
      {
        name: 'Top sources (joins · retained)',
        value: r.topSources.length
          ? r.topSources.map((s) => `${sanitize(s.source)} · ${s.joins} · ${s.retained}`).join('\n')
          : 'No joins in this period.',
      },
    )
    .setFooter({
      text: 'Counts only. Invite attribution is inferred from invite use counters (Discord API limitation).',
    });
}

export async function runWeeklyReport(ctx: BotContext, now = Date.now()): Promise<boolean> {
  const guildId = ctx.env.DISCORD_GUILD_ID;
  if (!ctx.config.get(guildId).growth.weeklyReport) return false;
  const d = new Date(now);
  if (d.getUTCDay() !== 1 || d.getUTCHours() < 9) return false;
  const last = Number(kvGet(ctx.db, `weeklyReport:${guildId}`) ?? 0);
  if (now - last < 6 * 86_400_000) return false;
  kvSet(ctx.db, `weeklyReport:${guildId}`, String(now));
  await ctx.logs.send('growth_reports', reportEmbed(buildGrowthReport(ctx.db, guildId, now, 7)));
  return true;
}

async function growthCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  const guildId = i.guildId!;
  if (sub === 'report') {
    const days = i.options.getInteger('days') ?? 7;
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [reportEmbed(buildGrowthReport(ctx.db, guildId, Date.now(), days))],
    });
    return;
  }
  if (sub === 'invites') {
    const rows = ctx.db
      .prepare(
        `SELECT i.code, i.label, i.uses, i.inviter_id,
                (SELECT COUNT(*) FROM members m WHERE m.guild_id = i.guild_id AND m.invite_code = i.code) AS joins,
                (SELECT COUNT(*) FROM members m WHERE m.guild_id = i.guild_id AND m.invite_code = i.code AND m.verified_at IS NOT NULL AND (m.left_at IS NULL OR m.left_at < m.joined_at)) AS retained
         FROM invites i WHERE i.guild_id = ? AND i.deleted_at IS NULL ORDER BY joins DESC, i.uses DESC LIMIT 15`,
      )
      .all(guildId) as {
      code: string;
      label: string | null;
      uses: number;
      inviter_id: string | null;
      joins: number;
      retained: number;
    }[];
    const body = rows.length
      ? rows
          .map(
            (r) =>
              `\`${r.code}\`${r.label ? ` **${sanitize(r.label)}**` : ''} · uses ${r.uses} · tracked joins ${r.joins} · retained ${r.retained}${r.inviter_id ? ` · <@${r.inviter_id}>` : ''}`,
          )
          .join('\n')
      : 'No invites tracked yet.';
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        brandEmbed('Invite sources', body).setFooter({
          text: inviteTrackingAvailable
            ? 'Tracking active'
            : 'Tracking inactive: bot needs Manage Server to read invites',
        }),
      ],
      allowedMentions: { parse: [] },
    });
    return;
  }
  if (sub === 'campaign') {
    const label = str(i.options.getString('label', true), 40, 'Label', 2);
    const channel = await ctx.client.channels.fetch(requireChannelId(ctx, 'welcome'));
    if (!channel || channel.type !== ChannelType.GuildText)
      throw new UserError('Welcome channel is not available.');
    const invite = await channel.createInvite({
      maxAge: 0,
      maxUses: 0,
      unique: true,
      reason: `Campaign invite: ${label} (by ${i.user.tag})`,
    });
    storeInvite(ctx, guildId, invite);
    ctx.db
      .prepare('UPDATE invites SET label = ? WHERE guild_id = ? AND code = ?')
      .run(label, guildId, invite.code);
    inviteCache.set(invite.code, { code: invite.code, uses: 0, inviterId: invite.inviterId, maxUses: 0 });
    await replyEphemeral(
      i,
      `Campaign invite **${label}**: ${invite.url}\nJoins through it appear under this label in /growth invites and weekly reports.`,
    );
    return;
  }
  if (sub === 'disboard') {
    const s = bumpStats(ctx, guildId);
    const next = s.last ? s.last.bumped_at + DISBOARD_BUMP_COOLDOWN_MS : null;
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        brandEmbed('DISBOARD')
          .addFields(
            { name: 'Bumps', value: `7d: ${s.last7} · 30d: ${s.last30} · total: ${s.total}`, inline: false },
            {
              name: 'Last bump',
              value: s.last
                ? `${discordTimestamp(s.last.bumped_at, 'R')}${s.last.user_id ? ` by <@${s.last.user_id}>` : ''}`
                : 'None recorded',
              inline: true,
            },
            {
              name: 'Next available',
              value: next ? (next <= Date.now() ? 'Now' : discordTimestamp(next, 'R')) : 'Now',
              inline: true,
            },
            { name: 'Listing tags (in priority order)', value: DISBOARD_LISTING.tags.join(', ') },
            { name: 'Short description', value: DISBOARD_LISTING.shortDescription },
          )
          .setFooter({ text: 'Full listing text: docs/EXTERNAL_BOTS.md. Bumps are manual only.' }),
      ],
      allowedMentions: { parse: [] },
    });
  }
}

export const growthModule: BotModule = {
  name: 'growth',
  register(ctx) {
    ctx.client.once('clientReady', async () => {
      const guild = await ctx.client.guilds.fetch(ctx.env.DISCORD_GUILD_ID).catch(() => null);
      if (guild) {
        await primeInviteCache(ctx, guild);
        setDailyMemberCount(ctx.db, guild.id, guild.memberCount);
      }
    });
    ctx.client.on(
      'guildMemberAdd',
      (m) => void onJoin(ctx, m).catch((err) => ctx.logger.error({ err }, 'join handler failed')),
    );
    ctx.client.on(
      'guildMemberRemove',
      (m) => void onLeave(ctx, m).catch((err) => ctx.logger.error({ err }, 'leave handler failed')),
    );
    ctx.client.on('inviteCreate', (inv) => {
      if (inv.guild?.id !== ctx.env.DISCORD_GUILD_ID) return;
      inviteCache.set(inv.code, {
        code: inv.code,
        uses: inv.uses ?? 0,
        inviterId: inv.inviterId,
        maxUses: inv.maxUses,
      });
      storeInvite(ctx, inv.guild.id, inv);
    });
    ctx.client.on('inviteDelete', (inv) => {
      if (inv.guild?.id !== ctx.env.DISCORD_GUILD_ID) return;
      // Keep the snapshot briefly: a max-uses invite is deleted right as the member joins.
      setTimeout(() => inviteCache.delete(inv.code), 30_000);
      ctx.db
        .prepare('UPDATE invites SET deleted_at = ? WHERE guild_id = ? AND code = ?')
        .run(Date.now(), inv.guild.id, inv.code);
    });
    ctx.client.on(
      'messageCreate',
      (m) =>
        void onDisboardMessage(ctx, m).catch((err) => ctx.logger.error({ err }, 'disboard handler failed')),
    );
  },
  jobs: [
    { id: 'bump-reminders', everyMs: 60_000, run: async (ctx) => void (await runBumpReminders(ctx)) },
    { id: 'weekly-report', everyMs: 30 * 60_000, run: async (ctx) => void (await runWeeklyReport(ctx)) },
    {
      id: 'member-count',
      everyMs: 60 * 60_000,
      run: async (ctx) => {
        const guild = await ctx.client.guilds.fetch(ctx.env.DISCORD_GUILD_ID);
        setDailyMemberCount(ctx.db, guild.id, guild.memberCount);
        await checkMilestones(ctx, guild);
      },
    },
  ],
  commands: [
    {
      name: 'growth',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('growth')
        .setDescription('Team: community growth analytics')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('report')
            .setDescription('Growth, retention and activity report')
            .addIntegerOption((o) =>
              o.setName('days').setDescription('Period in days (default 7)').setMinValue(1).setMaxValue(90),
            ),
        )
        .addSubcommand((s) => s.setName('invites').setDescription('Invite sources and retention'))
        .addSubcommand((s) =>
          s
            .setName('campaign')
            .setDescription('Create a labeled invite to measure a channel (e.g. x-bio, website)')
            .addStringOption((o) =>
              o.setName('label').setDescription('Campaign label').setRequired(true).setMaxLength(40),
            ),
        )
        .addSubcommand((s) =>
          s.setName('disboard').setDescription('DISBOARD bump statistics and listing text'),
        )
        .toJSON(),
      execute: growthCommand,
    },
  ],
};
