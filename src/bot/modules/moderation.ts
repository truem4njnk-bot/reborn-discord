import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ContextMenuCommandBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Message,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { CID } from '../../config/customIds.js';
import type { GuildConfig } from '../config.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed, sanitize, truncate } from '../core/embeds.js';
import { canActOn, isStaffMember } from '../core/guards.js';
import { channelId, fetchMember, str } from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { analyzeUrl, extractInvites, extractUrls, hostOf } from '../lib/links.js';
import { RaidDetector, SpamTracker } from '../lib/spam.js';

export const spamTracker = new SpamTracker();
export const raidDetector = new RaidDetector();

export type Detection = {
  rule: 'invite' | 'phishing' | 'link' | 'mentions' | 'spam';
  reason: string;
  severity: 'high' | 'medium';
  domain?: string;
};

/** Pure decision function: which rule (if any) a message violates. Unit-tested. */
export function evaluateMessage(
  input: {
    content: string;
    mentionCount: number;
    memberJoinedAt: number | null;
    userId: string;
    channelId: string;
    now: number;
    ownInviteCodes: Set<string>;
  },
  cfg: GuildConfig['moderation'],
  tracker: SpamTracker,
): Detection | null {
  const { content } = input;
  if (cfg.invites.enabled) {
    const codes = extractInvites(content).filter((c) => !input.ownInviteCodes.has(c));
    if (codes.length)
      return { rule: 'invite', reason: `Discord invite to another server (${codes[0]})`, severity: 'medium' };
  }
  if (cfg.links.enabled) {
    const urls = extractUrls(content);
    for (const url of urls) {
      const v = analyzeUrl(url, cfg.links);
      if (v.verdict === 'block')
        return { rule: 'phishing', reason: v.reason, severity: 'high', domain: v.host };
      if (v.verdict === 'suspicious')
        return { rule: 'link', reason: v.reason, severity: 'medium', domain: v.host };
    }
    const newMember =
      input.memberJoinedAt !== null &&
      input.now - input.memberJoinedAt < cfg.links.newMemberLinkHours * 3_600_000;
    if (newMember && urls.length) {
      const unknown = urls.find((u) => analyzeUrl(u, cfg.links).reason === 'No risk indicators');
      if (unknown)
        return {
          rule: 'link',
          reason: `Links to non-allow-listed domains are disabled for the first ${cfg.links.newMemberLinkHours}h of membership`,
          severity: 'medium',
          domain: hostOf(unknown) ?? undefined,
        };
    }
  }
  if (input.mentionCount > cfg.mentions.maxMentions)
    return { rule: 'mentions', reason: `${input.mentionCount} mentions in one message`, severity: 'medium' };
  if (cfg.antiSpam.enabled) {
    const v = tracker.check(input.userId, input.channelId, content, input.now, cfg.antiSpam);
    if (v.spam) return { rule: 'spam', reason: v.reason!, severity: 'medium' };
  }
  return null;
}

export function activeWarnings(ctx: BotContext, guildId: string, userId: string, windowDays: number): number {
  return (
    ctx.db
      .prepare(
        'SELECT COUNT(*) AS n FROM warnings WHERE guild_id = ? AND user_id = ? AND revoked_at IS NULL AND created_at >= ?',
      )
      .get(guildId, userId, Date.now() - windowDays * 86_400_000) as { n: number }
  ).n;
}

export function addWarning(
  ctx: BotContext,
  guildId: string,
  userId: string,
  moderatorId: string,
  reason: string,
  source: string,
): number {
  const res = ctx.db
    .prepare(
      'INSERT INTO warnings (guild_id, user_id, moderator_id, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(guildId, userId, moderatorId, reason, source, Date.now());
  return Number(res.lastInsertRowid);
}

function addCase(
  ctx: BotContext,
  guildId: string,
  userId: string,
  moderatorId: string,
  action: string,
  reason: string,
  meta?: unknown,
) {
  ctx.db
    .prepare(
      'INSERT INTO mod_cases (guild_id, user_id, moderator_id, action, reason, created_at, meta) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(guildId, userId, moderatorId, action, reason, Date.now(), meta ? JSON.stringify(meta) : null);
  ctx.metrics.moderationActions++;
}

/** Warn, and escalate to a timeout when the active-warning threshold is reached. Returns whether a timeout was applied. */
export async function warnAndEscalate(
  ctx: BotContext,
  member: GuildMember,
  moderatorId: string,
  reason: string,
  source: 'auto' | 'manual',
): Promise<{ warningId: number; timedOut: boolean; count: number }> {
  const cfg = ctx.config.get(member.guild.id).moderation;
  const warningId = addWarning(ctx, member.guild.id, member.id, moderatorId, reason, source);
  addCase(ctx, member.guild.id, member.id, moderatorId, 'warn', reason, { warningId, source });
  const count = activeWarnings(ctx, member.guild.id, member.id, cfg.warnWindowDays);
  let timedOut = false;
  if (count >= cfg.warnThresholdForTimeout && member.moderatable) {
    try {
      await member.timeout(cfg.timeoutMinutes * 60_000, `Automatic: ${count} active warnings`);
      timedOut = true;
      addCase(ctx, member.guild.id, member.id, ctx.client.user!.id, 'timeout', `${count} active warnings`, {
        minutes: cfg.timeoutMinutes,
      });
    } catch (err) {
      ctx.logger.warn({ err }, 'timeout failed');
    }
  }
  return { warningId, timedOut, count };
}

const ownInviteCache = { codes: new Set<string>(), at: 0 };
async function ownInviteCodes(message: Message): Promise<Set<string>> {
  if (Date.now() - ownInviteCache.at < 10 * 60_000) return ownInviteCache.codes;
  const codes = new Set<string>();
  try {
    const invites = await message.guild!.invites.fetch();
    invites.forEach((inv) => codes.add(inv.code.toLowerCase()));
    if (message.guild!.vanityURLCode) codes.add(message.guild!.vanityURLCode.toLowerCase());
  } catch {
    /* Missing Manage Server: all invites are treated as external, which is the safe default. */
  }
  ownInviteCache.codes = codes;
  ownInviteCache.at = Date.now();
  return codes;
}

export function isExempt(ctx: BotContext, message: Message): boolean {
  const cfg = ctx.config.get(message.guildId!).moderation;
  if (!cfg.enabled) return true;
  if (message.author.bot || message.webhookId || message.system) return true;
  if (message.author.id === message.guild?.ownerId) return true;
  if (isStaffMember(message.member)) return true;
  if (cfg.exemptChannels.includes(message.channelId)) return true;
  const parent = message.channel.isThread() ? message.channel.parentId : null;
  if (parent && cfg.exemptChannels.includes(parent)) return true;
  if (message.member && cfg.exemptRoles.some((r) => message.member!.roles.cache.has(r))) return true;
  // Ticket threads: users may need to paste suspicious links as evidence.
  if (parent && parent === channelId(ctx, 'support_tickets')) return true;
  return false;
}

async function onMessage(ctx: BotContext, message: Message): Promise<boolean> {
  if (!message.inGuild() || message.guildId !== ctx.env.DISCORD_GUILD_ID || isExempt(ctx, message))
    return false;
  const cfg = ctx.config.get(message.guildId).moderation;
  const detection = evaluateMessage(
    {
      content: message.content,
      mentionCount:
        message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0),
      memberJoinedAt: message.member?.joinedTimestamp ?? null,
      userId: message.author.id,
      channelId: message.channelId,
      now: Date.now(),
      ownInviteCodes: await ownInviteCodes(message),
    },
    cfg,
    spamTracker,
  );
  if (!detection) return false;

  await message.delete().catch(() => undefined);
  if (detection.rule === 'spam') spamTracker.reset(message.author.id);
  const member = message.member ?? (await fetchMember(message.guild, message.author.id));
  let outcome = 'Message removed';
  let warningId: number | null = null;
  if (member) {
    const res = await warnAndEscalate(
      ctx,
      member,
      ctx.client.user!.id,
      `${detection.rule}: ${detection.reason}`,
      'auto',
    );
    warningId = res.warningId;
    outcome = res.timedOut ? `Removed, warning ${res.count}, timed out` : `Removed, warning ${res.count}`;
  }
  await message.author
    .send({
      embeds: [
        brandEmbed(
          'Your message in REBORN was removed',
          `Reason: ${detection.reason}.\nIf this was a mistake, a moderator can review it. Reply in a ticket if you need help. REBORN staff will never DM you first asking for funds or wallet access.`,
        ),
      ],
    })
    .catch(() => undefined);
  const components = warningId
    ? [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`${CID.falsePositive}:${warningId}`)
            .setLabel(
              detection.domain
                ? `False positive (allow ${truncate(detection.domain, 40)})`
                : 'False positive',
            )
            .setStyle(ButtonStyle.Secondary),
        ),
      ]
    : [];
  await ctx.logs.send('mod_log', {
    embeds: [
      logEmbed(
        `Auto-moderation · ${detection.rule}`,
        [
          ['Member', `<@${message.author.id}> (${message.author.id})`],
          ['Channel', `<#${message.channelId}>`],
          ['Reason', detection.reason],
          ['Outcome', outcome],
        ],
        `\`\`\`\n${truncate(sanitize(message.content).replace(/`/g, "'"), 900)}\n\`\`\``,
      ),
    ],
    components,
  });
  return true;
}

async function falsePositive(i: ButtonInteraction, args: string[], ctx: BotContext) {
  const id = Number(args[0]);
  if (!Number.isInteger(id)) throw new UserError('Invalid warning.');
  const w = ctx.db.prepare('SELECT * FROM warnings WHERE id = ? AND guild_id = ?').get(id, i.guildId) as
    { id: number; user_id: string; reason: string; revoked_at: number | null } | undefined;
  if (!w) throw new UserError('Warning not found.');
  if (w.revoked_at) throw new UserError('Already reviewed.');
  ctx.db
    .prepare('UPDATE warnings SET revoked_at = ?, revoked_by = ? WHERE id = ?')
    .run(Date.now(), i.user.id, id);
  addCase(ctx, i.guildId!, w.user_id, i.user.id, 'false_positive', w.reason, { warningId: id });
  const label = (i.component as { label?: string | null }).label ?? '';
  const domain = label.match(/allow (.+)\)$/)?.[1];
  const notes = ['Warning revoked.'];
  if (domain && !domain.endsWith('…')) {
    const cfg = ctx.config.get(i.guildId!);
    if (!cfg.moderation.links.allowedDomains.includes(domain)) {
      cfg.moderation.links.allowedDomains.push(domain);
      ctx.config.save(i.guildId!, cfg);
      notes.push(`\`${domain}\` added to the allow list.`);
    }
  }
  const member = await fetchMember(i.guild!, w.user_id);
  if (member?.isCommunicationDisabled() && member.moderatable) {
    await member.timeout(null, 'False positive reviewed').catch(() => undefined);
    notes.push('Timeout removed.');
  }
  await i.update({ components: [] });
  await i.followUp({
    content: `Reviewed by <@${i.user.id}>: ${notes.join(' ')}`,
    allowedMentions: { parse: [] },
  });
}

async function modCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const guild = i.guild!;
  const actor = await fetchMember(guild, i.user.id);
  if (!actor) throw new UserError('Could not load your membership.');
  const name = i.commandName;
  if (name === 'warnings') {
    const user = i.options.getUser('user', true);
    const rows = ctx.db
      .prepare(
        'SELECT id, reason, source, created_at, revoked_at FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 15',
      )
      .all(i.guildId, user.id) as {
      id: number;
      reason: string;
      source: string;
      created_at: number;
      revoked_at: number | null;
    }[];
    const body = rows.length
      ? rows
          .map(
            (r) =>
              `\`#${r.id}\` <t:${Math.floor(r.created_at / 1000)}:d> ${r.revoked_at ? '~~' : ''}${truncate(r.reason, 120)}${r.revoked_at ? '~~ (revoked)' : ''} · ${r.source}`,
          )
          .join('\n')
      : 'No warnings.';
    await i.reply({ flags: MessageFlags.Ephemeral, embeds: [brandEmbed(`Warnings · ${user.tag}`, body)] });
    return;
  }
  if (name === 'unwarn') {
    const id = i.options.getInteger('id', true);
    const res = ctx.db
      .prepare(
        'UPDATE warnings SET revoked_at = ?, revoked_by = ? WHERE id = ? AND guild_id = ? AND revoked_at IS NULL',
      )
      .run(Date.now(), i.user.id, id, i.guildId);
    if (!res.changes) throw new UserError('No active warning with that ID.');
    await ctx.logs.send(
      'mod_log',
      logEmbed('Warning revoked', [
        ['Warning', `#${id}`],
        ['By', `<@${i.user.id}>`],
      ]),
    );
    await replyEphemeral(i, `Warning #${id} revoked.`);
    return;
  }
  const user = i.options.getUser('user', true);
  const reason = str(i.options.getString('reason') ?? 'No reason provided', 400, 'Reason');
  const target = await fetchMember(guild, user.id);
  if (!target) throw new UserError('That user is not a member of this server.');
  if (target.user.bot) throw new UserError('Bots cannot be moderated with this command.');
  if (!canActOn(actor, target)) throw new UserError('You can only moderate members below your highest role.');
  if (name === 'warn') {
    const res = await warnAndEscalate(ctx, target, i.user.id, reason, 'manual');
    await target
      .send({ embeds: [brandEmbed('You received a warning in REBORN', `Reason: ${sanitize(reason)}`)] })
      .catch(() => undefined);
    await ctx.logs.send(
      'mod_log',
      logEmbed('Warning', [
        ['Member', `<@${target.id}> (${target.id})`],
        ['Moderator', `<@${i.user.id}>`],
        ['Reason', sanitize(reason)],
        ['Active warnings', String(res.count)],
        ['Timeout', res.timedOut ? 'Applied automatically' : 'No'],
      ]),
    );
    await replyEphemeral(
      i,
      `Warned <@${target.id}> (warning #${res.warningId}, ${res.count} active).${res.timedOut ? ' Timeout applied.' : ''}`,
    );
    return;
  }
  if (!target.moderatable) throw new UserError('I cannot moderate this member (role hierarchy).');
  if (name === 'timeout') {
    const minutes = i.options.getInteger('minutes', true);
    await target.timeout(minutes * 60_000, `${i.user.tag}: ${reason}`);
    addCase(ctx, i.guildId!, target.id, i.user.id, 'timeout', reason, { minutes });
    await ctx.logs.send(
      'mod_log',
      logEmbed('Timeout', [
        ['Member', `<@${target.id}> (${target.id})`],
        ['Moderator', `<@${i.user.id}>`],
        ['Duration', `${minutes} min`],
        ['Reason', sanitize(reason)],
      ]),
    );
    await replyEphemeral(i, `Timed out <@${target.id}> for ${minutes} minutes.`);
    return;
  }
  if (name === 'untimeout') {
    await target.timeout(null, `${i.user.tag}: ${reason}`);
    addCase(ctx, i.guildId!, target.id, i.user.id, 'untimeout', reason);
    await ctx.logs.send(
      'mod_log',
      logEmbed('Timeout removed', [
        ['Member', `<@${target.id}>`],
        ['Moderator', `<@${i.user.id}>`],
        ['Reason', sanitize(reason)],
      ]),
    );
    await replyEphemeral(i, `Removed timeout for <@${target.id}>.`);
  }
}

// ── Reports ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function fileReport(
  ctx: BotContext,
  guildId: string,
  reporterId: string,
  reason: string,
  targetId: string | null,
  messageLink: string | null,
): Promise<number> {
  const recent = (
    ctx.db
      .prepare('SELECT COUNT(*) AS n FROM reports WHERE guild_id = ? AND reporter_id = ? AND created_at > ?')
      .get(guildId, reporterId, Date.now() - 3_600_000) as { n: number }
  ).n;
  if (recent >= 5)
    throw new UserError('You have sent several reports in the last hour. The team is reviewing them.');
  const res = ctx.db
    .prepare(
      "INSERT INTO reports (guild_id, reporter_id, target_id, message_link, reason, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
    )
    .run(guildId, reporterId, targetId, messageLink, reason, Date.now());
  const id = Number(res.lastInsertRowid);
  await ctx.logs.send('mod_queue', {
    embeds: [
      logEmbed(`Report #${id}`, [
        ['Reporter', `<@${reporterId}>`],
        ['Reported', targetId ? `<@${targetId}> (${targetId})` : 'Not specified'],
        ['Message', messageLink ?? '—'],
        ['Reason', sanitize(reason)],
      ]),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${CID.reportResolve}:${id}:actioned`)
          .setLabel('Actioned')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`${CID.reportResolve}:${id}:dismissed`)
          .setLabel('Dismiss')
          .setStyle(ButtonStyle.Secondary),
      ),
    ],
  });
  return id;
}

function reportModal(customId: string, withTarget: boolean) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle('Report to moderators');
  if (withTarget)
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('target')
          .setLabel('Username, user ID or message link (optional)')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(200)
          .setRequired(false),
      ),
    );
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('reason')
        .setLabel('What happened?')
        .setStyle(TextInputStyle.Paragraph)
        .setMinLength(10)
        .setMaxLength(1000)
        .setRequired(true),
    ),
  );
  return modal;
}

export const moderationModule: BotModule = {
  name: 'moderation',
  register(ctx) {
    ctx.client.on('messageCreate', (message) => {
      void onMessage(ctx, message).catch((err) => ctx.logger.error({ err }, 'moderation pipeline failed'));
    });
  },
  commands: [
    {
      name: 'warn',
      level: 'moderator',
      data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Warn a member')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addStringOption((o) =>
          o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400),
        )
        .toJSON(),
      execute: modCommand,
    },
    {
      name: 'warnings',
      level: 'moderator',
      data: new SlashCommandBuilder()
        .setName('warnings')
        .setDescription('List warnings for a member')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .toJSON(),
      execute: modCommand,
    },
    {
      name: 'unwarn',
      level: 'moderator',
      data: new SlashCommandBuilder()
        .setName('unwarn')
        .setDescription('Revoke a warning')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addIntegerOption((o) =>
          o.setName('id').setDescription('Warning ID').setRequired(true).setMinValue(1),
        )
        .toJSON(),
      execute: modCommand,
    },
    {
      name: 'timeout',
      level: 'moderator',
      data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('Timeout a member')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addIntegerOption((o) =>
          o
            .setName('minutes')
            .setDescription('Duration in minutes (max 28 days)')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(40320),
        )
        .addStringOption((o) =>
          o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400),
        )
        .toJSON(),
      execute: modCommand,
    },
    {
      name: 'untimeout',
      level: 'moderator',
      data: new SlashCommandBuilder()
        .setName('untimeout')
        .setDescription('Remove a timeout')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
        .toJSON(),
      execute: modCommand,
    },
    {
      name: 'report',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('report')
        .setDescription('Privately report a member or a scam to moderators')
        .setDMPermission(false)
        .addUserOption((o) => o.setName('user').setDescription('Member to report (optional)'))
        .toJSON(),
      async execute(i) {
        const user = i.options.getUser('user');
        await i.showModal(reportModal(`${CID.reportModal}:${user?.id ?? 'none'}`, !user));
      },
    },
  ],
  contextCommands: [
    {
      name: 'Report message',
      level: 'member',
      data: new ContextMenuCommandBuilder()
        .setName('Report message')
        .setType(ApplicationCommandType.Message)
        .setDMPermission(false)
        .toJSON(),
      async execute(i) {
        const msg = (i as MessageContextMenuCommandInteraction).targetMessage;
        await i.showModal(
          reportModal(`${CID.reportModal}:${msg.author.id}:${msg.channelId}:${msg.id}`, false),
        );
      },
    },
  ],
  components: [
    {
      prefix: CID.reportOpen,
      level: 'member',
      handle: async (i) => {
        if (i.isButton()) await i.showModal(reportModal(`${CID.reportModal}:none`, true));
      },
    },
    {
      prefix: CID.reportModal,
      level: 'member',
      handle: async (i, args, ctx) => {
        const m = i as ModalSubmitInteraction;
        const reason = str(m.fields.getTextInputValue('reason'), 1000, 'Reason', 10);
        let targetId = args[0] && /^\d{17,20}$/.test(args[0]) ? args[0] : null;
        let link: string | null = args[2]
          ? `https://discord.com/channels/${m.guildId}/${args[1]}/${args[2]}`
          : null;
        const free = m.fields.fields.has('target') ? m.fields.getTextInputValue('target').trim() : '';
        if (free) {
          const linkMatch = free.match(/https:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/\d+\/\d+\/\d+/);
          if (linkMatch) link = linkMatch[0];
          const idMatch = free.match(/\d{17,20}/);
          if (!targetId && idMatch && !linkMatch) targetId = idMatch[0];
        }
        const id = await fileReport(
          ctx,
          m.guildId!,
          m.user.id,
          free && !targetId && !link ? `${reason}\n(Reported: ${free})` : reason,
          targetId,
          link,
        );
        await replyEphemeral(m, `Thank you. Report #${id} was sent privately to the moderators.`);
      },
    },
    {
      prefix: CID.reportResolve,
      level: 'moderator',
      handle: async (i, args, ctx) => {
        const [idRaw, status] = args;
        const id = Number(idRaw);
        if (!Number.isInteger(id) || !['actioned', 'dismissed'].includes(status ?? ''))
          throw new UserError('Invalid action.');
        const res = ctx.db
          .prepare(
            "UPDATE reports SET status = ?, handled_by = ?, handled_at = ? WHERE id = ? AND guild_id = ? AND status = 'open'",
          )
          .run(status!, i.user.id, Date.now(), id, i.guildId);
        if (!res.changes) throw new UserError('This report was already handled.');
        await (i as ButtonInteraction).update({ components: [] });
        await i.followUp({
          content: `Report #${id} marked **${status}** by <@${i.user.id}>.`,
          allowedMentions: { parse: [] },
        });
      },
    },
    {
      prefix: CID.falsePositive,
      level: 'moderator',
      handle: (i, a, ctx) => falsePositive(i as ButtonInteraction, a, ctx),
    },
  ],
};
