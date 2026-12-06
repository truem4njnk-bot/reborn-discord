import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { RestGuildApi } from '../../builder/api.js';
import { backupGuild } from '../../builder/backup.js';
import { renderReport } from '../../builder/report.js';
import { ResourceStore } from '../../builder/resources.js';
import { listRuns } from '../../builder/rollback.js';
import { apply, currentStage, plan, type BuilderDeps } from '../../builder/service.js';
import { STAGE_LABELS, isStage, type Stage } from '../../config/blueprint/types.js';
import { CID } from '../../config/customIds.js';
import { RUNTIME_PERMS } from '../../config/permissions.js';
import { backupDb } from '../../core/db.js';
import { missing, permBits } from '../../core/permissions.js';
import { ConfigError, flattenConfig } from '../config.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed, sanitize, truncate } from '../core/embeds.js';
import { hasLevel } from '../core/guards.js';
import { channelId, roleId, str } from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';

function builderDeps(ctx: BotContext): BuilderDeps {
  return {
    api: new RestGuildApi({
      token: ctx.env.DISCORD_TOKEN,
      guildId: ctx.env.DISCORD_GUILD_ID,
      rest: ctx.client.rest,
      reason: 'REBORN /setup',
    }),
    db: ctx.db,
    guildId: ctx.env.DISCORD_GUILD_ID,
    appId: ctx.env.DISCORD_CLIENT_ID,
    logger: ctx.logger,
    backupDir: ctx.env.BACKUP_DIR,
    reportDir: ctx.env.REPORT_DIR,
  };
}

/** Only the server owner (or OWNER_USER_ID) may approve a builder plan from Discord. */
function isOwner(i: { user: { id: string }; guild: { ownerId: string } | null }, ctx: BotContext): boolean {
  return i.user.id === i.guild?.ownerId || i.user.id === ctx.env.OWNER_USER_ID;
}

async function setupCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  const cur = currentStage(ctx.db, i.guildId!);
  if (sub === 'status') {
    const runs = listRuns(ctx.db, i.guildId!, 5);
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        brandEmbed('Server Builder')
          .addFields({ name: 'Current stage', value: STAGE_LABELS[cur] })
          .addFields({
            name: 'Recent runs',
            value: runs.length
              ? runs
                  .map((r) => `\`${r.id.slice(0, 24)}\` ${r.stage} · ${r.status} · plan ${r.plan_hash}`)
                  .join('\n')
              : 'None',
          })
          .addFields({
            name: 'Next',
            value:
              '`/setup sync` checks drift for the current stage. `/setup stage` previews the next stage.',
          }),
      ],
    });
    return;
  }
  const stageArg = sub === 'stage' ? i.options.getString('stage', true) : cur;
  if (!isStage(stageArg)) throw new UserError('Invalid stage.');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const { plan: p } = await plan(builderDeps(ctx), stageArg);
  const report = renderReport(p);
  const summary = p.ops.length
    ? p.ops
        .slice(0, 15)
        .map((o) => `- ${o.summary}`)
        .join('\n') + (p.ops.length > 15 ? `\n…and ${p.ops.length - 15} more (see report)` : '')
    : 'No changes needed.';
  const components =
    p.ops.length && !p.errors.length
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setCustomId(`${CID.setupApply}:${stageArg}:${p.hash}`)
              .setLabel(`Apply plan ${p.hash} (owner only)`)
              .setStyle(ButtonStyle.Danger),
          ),
        ]
      : [];
  await i.editReply({
    embeds: [
      brandEmbed(`Dry run · ${STAGE_LABELS[stageArg]}`, truncate(summary, 3500)).addFields(
        { name: 'Plan hash', value: `\`${p.hash}\``, inline: true },
        { name: 'Operations', value: String(p.ops.length), inline: true },
        { name: 'Errors / warnings', value: `${p.errors.length} / ${p.warnings.length}`, inline: true },
      ),
    ],
    files: [new AttachmentBuilder(Buffer.from(report, 'utf8'), { name: `plan-${p.hash}.md` })],
    components,
  });
}

async function setupApply(i: ButtonInteraction, args: string[], ctx: BotContext) {
  if (!isOwner(i, ctx)) throw new UserError('Only the server owner can approve and apply a builder plan.');
  const [stage, hash] = args;
  if (!stage || !isStage(stage) || !hash || !/^[a-f0-9]{12}$/.test(hash))
    throw new UserError('Invalid plan reference.');
  await i.update({ content: `Applying plan ${hash}…`, components: [] });
  try {
    const { result, backupPath } = await apply(builderDeps(ctx), stage as Stage, hash);
    await ctx.logs.send(
      'bot_log',
      logEmbed('Builder run', [
        ['Run', result.runId],
        ['Stage', STAGE_LABELS[stage as Stage]],
        ['Status', result.status],
        ['Applied', String(result.applied)],
        ['By', `<@${i.user.id}>`],
      ]),
    );
    await i.followUp({
      flags: MessageFlags.Ephemeral,
      content: `Run \`${result.runId}\`: **${result.status}**, ${result.applied} operation(s) applied.${result.error ? `\nError: ${result.error}` : ''}\nBackup: \`${backupPath}\`\nRollback (server shell): \`npm run builder -- rollback ${result.runId} --yes\``,
    });
  } catch (err) {
    throw new UserError(err instanceof Error ? err.message : String(err));
  }
}

async function configCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  const guildId = i.guildId!;
  if (sub === 'view') {
    const section = i.options.getString('section');
    const cfg = ctx.config.get(guildId) as Record<string, unknown>;
    const data = section ? { [section]: cfg[section] } : cfg;
    const lines = flattenConfig(data).map(([k, v]) => `\`${k}\` = ${truncate(v, 120)}`);
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [brandEmbed('Configuration', truncate(lines.join('\n'), 4000))],
    });
    return;
  }
  if (sub === 'set') {
    const key = i.options.getString('key', true);
    const value = i.options.getString('value', true);
    try {
      const { before, after } = ctx.config.setPath(guildId, key, value);
      await ctx.logs.send(
        'bot_log',
        logEmbed('Configuration changed', [
          ['Key', key],
          ['Before', JSON.stringify(before)],
          ['After', JSON.stringify(after)],
          ['By', `<@${i.user.id}>`],
        ]),
      );
      await replyEphemeral(i, `\`${key}\` updated.`);
    } catch (err) {
      if (err instanceof ConfigError) throw new UserError(err.message);
      throw err;
    }
    return;
  }
  if (sub === 'exempt') {
    const action = i.options.getString('action', true);
    const role = i.options.getRole('role');
    const channel = i.options.getChannel('channel');
    if (!role && !channel) throw new UserError('Provide a role or a channel.');
    const cfg = structuredClone(ctx.config.get(guildId));
    const apply = (list: string[], id: string) =>
      action === 'add' ? [...new Set([...list, id])] : list.filter((x) => x !== id);
    if (role) cfg.moderation.exemptRoles = apply(cfg.moderation.exemptRoles, role.id);
    if (channel) cfg.moderation.exemptChannels = apply(cfg.moderation.exemptChannels, channel.id);
    ctx.config.save(guildId, cfg);
    await ctx.logs.send(
      'bot_log',
      logEmbed(`Moderation exemption ${action === 'add' ? 'added' : 'removed'}`, [
        ['Target', role ? `<@&${role.id}>` : `<#${channel!.id}>`],
        ['By', `<@${i.user.id}>`],
      ]),
    );
    await replyEphemeral(i, `Exemption ${action === 'add' ? 'added' : 'removed'}.`);
  }
}

/** Channels /announce can post to. News, development updates and events all go to announcements. */
const ANNOUNCE_CHANNELS = {
  announcements: 'announcements',
  general: 'general',
} as const;
/** Targets of the original layout (now archived), mapped so announcement modals opened before the update still work. */
const ANNOUNCE_ALIASES: Record<string, keyof typeof ANNOUNCE_CHANNELS> = {
  dev_updates: 'announcements',
  events: 'announcements',
};

async function announceCommand(i: ChatInputCommandInteraction) {
  const channel = i.options.getString('channel') ?? 'announcements';
  const ping = i.options.getString('ping') ?? 'none';
  if (!Object.hasOwn(ANNOUNCE_CHANNELS, channel)) throw new UserError('Invalid channel.');
  if (!['none', 'event_alerts', 'everyone'].includes(ping)) throw new UserError('Invalid ping option.');
  if (ping === 'everyone' && !hasLevel(i, 'admin'))
    throw new UserError('Only administrators can ping everyone.');
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`${CID.announceModal}:${channel}:${ping}`)
      .setTitle('New announcement')
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('title')
            .setLabel('Title')
            .setStyle(TextInputStyle.Short)
            .setMinLength(3)
            .setMaxLength(200)
            .setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('body')
            .setLabel('Body (Markdown supported)')
            .setStyle(TextInputStyle.Paragraph)
            .setMinLength(10)
            .setMaxLength(3800)
            .setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('link')
            .setLabel('Link (optional, https://)')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(300)
            .setRequired(false),
        ),
      ),
  );
}

async function announceSubmit(i: ModalSubmitInteraction, args: string[], ctx: BotContext) {
  const [rawKey, ping] = args;
  const channelKey = rawKey ? (ANNOUNCE_ALIASES[rawKey] ?? rawKey) : undefined;
  if (!channelKey || !Object.hasOwn(ANNOUNCE_CHANNELS, channelKey)) throw new UserError('Invalid channel.');
  if (ping === 'everyone' && !hasLevel(i, 'admin'))
    throw new UserError('Only administrators can ping everyone.');
  const title = str(i.fields.getTextInputValue('title'), 200, 'Title', 3);
  const body = str(i.fields.getTextInputValue('body'), 3800, 'Body', 10);
  const link = i.fields.getTextInputValue('link').trim();
  if (link && !/^https:\/\/\S+$/.test(link)) throw new UserError('Link must start with https://');
  const id = channelId(ctx, channelKey);
  const channel = id ? await ctx.client.channels.fetch(id) : null;
  if (!channel?.isSendable()) throw new UserError('Announcement channel is not available.');
  const alerts = roleId(ctx, 'event_alerts');
  const embed = brandEmbed(title, body);
  if (link) embed.setURL(link);
  const msg = await channel.send({
    content:
      ping === 'everyone' ? '@everyone' : ping === 'event_alerts' && alerts ? `<@&${alerts}>` : undefined,
    allowedMentions:
      ping === 'everyone'
        ? { parse: ['everyone'] }
        : { roles: ping === 'event_alerts' && alerts ? [alerts] : [] },
    embeds: [embed],
  });
  if (channel.type === ChannelType.GuildAnnouncement && msg.crosspostable)
    await msg.crosspost().catch(() => undefined);
  await ctx.logs.send(
    'bot_log',
    logEmbed('Announcement posted', [
      ['Channel', `<#${channel.id}>`],
      ['Title', sanitize(title)],
      ['By', `<@${i.user.id}>`],
    ]),
  );
  await replyEphemeral(i, `Posted: ${msg.url}`);
}

async function statsCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const g = i.guildId!;
  const n = (sql: string, ...p: (string | number)[]) =>
    (ctx.db.prepare(sql).get(...p) as { n: number | null }).n ?? 0;
  const week = Date.now() - 7 * 86_400_000;
  const verifiedRole = roleId(ctx, 'verified');
  const verified = verifiedRole ? ((await i.guild!.roles.fetch(verifiedRole))?.members.size ?? 0) : 0;
  const e = brandEmbed('REBORN community').addFields(
    { name: 'Members', value: String(i.guild!.memberCount), inline: true },
    { name: 'Verified (cached)', value: String(verified), inline: true },
    {
      name: 'Joined (7d)',
      value: String(
        n("SELECT COUNT(*) AS n FROM member_events WHERE guild_id = ? AND type = 'join' AND at > ?", g, week),
      ),
      inline: true,
    },
    {
      name: 'Suggestions',
      value: String(n('SELECT COUNT(*) AS n FROM suggestions WHERE guild_id = ?', g)),
      inline: true,
    },
    {
      name: 'Showcases',
      value: String(n("SELECT COUNT(*) AS n FROM submissions WHERE guild_id = ? AND type = 'showcase'", g)),
      inline: true,
    },
    {
      name: 'Revival proposals',
      value: String(
        n("SELECT COUNT(*) AS n FROM submissions WHERE guild_id = ? AND type = 'listing_revive'", g),
      ),
      inline: true,
    },
  );
  if (hasLevel(i, 'moderator')) {
    e.addFields(
      {
        name: 'Open tickets',
        value: String(n("SELECT COUNT(*) AS n FROM tickets WHERE guild_id = ? AND status = 'open'", g)),
        inline: true,
      },
      {
        name: 'Open reports',
        value: String(n("SELECT COUNT(*) AS n FROM reports WHERE guild_id = ? AND status = 'open'", g)),
        inline: true,
      },
      {
        name: 'Mod actions (7d)',
        value: String(
          n('SELECT COUNT(*) AS n FROM mod_cases WHERE guild_id = ? AND created_at > ?', g, week),
        ),
        inline: true,
      },
    );
  }
  await i.reply({ flags: MessageFlags.Ephemeral, embeds: [e] });
}

export function healthSnapshot(ctx: BotContext) {
  let dbOk = true;
  try {
    ctx.db.prepare('SELECT 1').get();
  } catch {
    dbOk = false;
  }
  return {
    ready: ctx.client.isReady(),
    wsPing: ctx.client.ws.ping,
    uptimeSeconds: Math.round((Date.now() - ctx.startedAt) / 1000),
    db: dbOk,
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    interactions: ctx.metrics.interactions,
    errors: ctx.metrics.errors,
    moderationActions: ctx.metrics.moderationActions,
  };
}

async function healthCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const h = healthSnapshot(ctx);
  const me = await i.guild!.members.fetchMe();
  const bits = me.permissions.bitfield;
  const missingRequired = missing(
    bits,
    RUNTIME_PERMS.filter((p) => !p.optional).map((p) => p.perm),
  );
  const missingOptional = missing(
    bits,
    RUNTIME_PERMS.filter((p) => p.optional).map((p) => p.perm),
  );
  const extra = me.permissions.has(PermissionFlagsBits.Administrator)
    ? 'Administrator (reduce to the runtime set after building)'
    : (bits & ~permBits(RUNTIME_PERMS.map((p) => p.perm))) !== 0n
      ? 'Has build-phase permissions beyond the runtime set (consider reducing)'
      : 'Least privilege';
  const unconfigured = ['mod_log', 'member_log', 'ticket_log', 'bot_status', 'support', 'verified'].filter(
    (k) => !ctx.resources.id(k),
  );
  await i.reply({
    flags: MessageFlags.Ephemeral,
    embeds: [
      brandEmbed('Health').addFields(
        { name: 'Gateway', value: h.ready ? `Ready · ${h.wsPing} ms` : 'Not ready', inline: true },
        { name: 'Database', value: h.db ? 'OK' : 'ERROR', inline: true },
        {
          name: 'Uptime',
          value: `${Math.floor(h.uptimeSeconds / 3600)}h ${Math.floor((h.uptimeSeconds % 3600) / 60)}m`,
          inline: true,
        },
        { name: 'Memory', value: `${h.memoryMb} MB`, inline: true },
        { name: 'Interactions / errors', value: `${h.interactions} / ${h.errors}`, inline: true },
        { name: 'Stage', value: STAGE_LABELS[currentStage(ctx.db, i.guildId!)], inline: true },
        { name: 'Missing required permissions', value: missingRequired.join(', ') || 'None' },
        { name: 'Missing optional permissions', value: missingOptional.join(', ') || 'None' },
        { name: 'Permission profile', value: extra },
        { name: 'Builder resources missing', value: unconfigured.join(', ') || 'None' },
        { name: 'Last error', value: ctx.metrics.lastError ? truncate(ctx.metrics.lastError, 300) : 'None' },
      ),
    ],
  });
}

async function backupCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  mkdirSync(ctx.env.BACKUP_DIR, { recursive: true });
  const dbPath = join(ctx.env.BACKUP_DIR, `reborn-db-${ts}.sqlite`);
  backupDb(ctx.db, dbPath);
  const guildPath = await backupGuild(
    builderDeps(ctx).api,
    new ResourceStore(ctx.db, i.guildId!),
    ctx.env.BACKUP_DIR,
    'manual',
  );
  await ctx.logs.send(
    'bot_log',
    logEmbed('Backup created', [
      ['By', `<@${i.user.id}>`],
      ['Database', dbPath],
      ['Guild config', guildPath],
    ]),
  );
  await i.editReply(
    `Backups written on the server (not uploaded to Discord for privacy):\n- Database: \`${dbPath}\`\n- Guild configuration: \`${guildPath}\``,
  );
}

const HELP: { level: 'member' | 'moderator' | 'community' | 'admin'; lines: string[] }[] = [
  {
    level: 'member',
    lines: [
      '`/verify` accept the rules and get access',
      '`/roles` choose interests',
      '`/ticket open` private support ticket',
      '`/report` private report to moderators',
      '`/suggest` propose a feature · `/feedback` private feedback',
      '`/showcase` show a project · `/cofounder` find a partner',
      '`/listing revive` now · `sell|buy` from public launch (marketplace forum)',
      '`/rep view|top` reputation · `/stats` community stats',
    ],
  },
  {
    level: 'community',
    lines: ['`/announce` · `/event` · `/ama` · `/poll` · `/supporter` · `/suggestion status` · `/growth`'],
  },
  {
    level: 'moderator',
    lines: ['`/warn` · `/warnings` · `/unwarn` · `/timeout` · `/untimeout` · `/ticket add|remove`'],
  },
  {
    level: 'admin',
    lines: ['`/setup status|sync|stage` · `/config view|set|exempt` · `/health` · `/backup` · `/bots`'],
  },
];

export const adminModule: BotModule = {
  name: 'admin',
  commands: [
    {
      name: 'setup',
      level: 'admin',
      data: new SlashCommandBuilder()
        .setName('setup')
        .setDescription('Admin: Server Builder (dry-run first, owner approval to apply)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((s) => s.setName('status').setDescription('Current stage and recent builder runs'))
        .addSubcommand((s) =>
          s
            .setName('sync')
            .setDescription('Dry-run: compare the server with the blueprint for the current stage'),
        )
        .addSubcommand((s) =>
          s
            .setName('stage')
            .setDescription('Dry-run: preview activating a stage')
            .addStringOption((o) =>
              o
                .setName('stage')
                .setDescription('Stage')
                .setRequired(true)
                .addChoices(
                  { name: 'Pre-Launch', value: 'prelaunch' },
                  { name: 'Public Launch', value: 'launch' },
                  { name: 'Scale', value: 'scale' },
                ),
            ),
        )
        .toJSON(),
      execute: setupCommand,
    },
    {
      name: 'config',
      level: 'admin',
      data: new SlashCommandBuilder()
        .setName('config')
        .setDescription('Admin: bot configuration')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('view')
            .setDescription('View configuration')
            .addStringOption((o) =>
              o
                .setName('section')
                .setDescription('Section')
                .addChoices(
                  ...[
                    'verification',
                    'moderation',
                    'reputation',
                    'tickets',
                    'marketplace',
                    'earlySupporter',
                    'growth',
                    'externalBots',
                  ].map((v) => ({ name: v, value: v })),
                ),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('set')
            .setDescription('Set a value, e.g. key: moderation.timeoutMinutes value: 30')
            .addStringOption((o) =>
              o.setName('key').setDescription('Dotted key').setRequired(true).setMaxLength(80),
            )
            .addStringOption((o) =>
              o
                .setName('value')
                .setDescription('Value (lists: comma separated)')
                .setRequired(true)
                .setMaxLength(1000),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('exempt')
            .setDescription('Exempt a role or channel from automatic moderation')
            .addStringOption((o) =>
              o
                .setName('action')
                .setDescription('Add or remove')
                .setRequired(true)
                .addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }),
            )
            .addRoleOption((o) => o.setName('role').setDescription('Role'))
            .addChannelOption((o) => o.setName('channel').setDescription('Channel')),
        )
        .toJSON(),
      execute: configCommand,
    },
    {
      name: 'announce',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('announce')
        .setDescription('Team: post an announcement')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addStringOption((o) =>
          o
            .setName('channel')
            .setDescription('Target channel')
            .addChoices(
              { name: 'announcements (news, development updates, events)', value: 'announcements' },
              { name: 'general', value: 'general' },
            ),
        )
        .addStringOption((o) =>
          o
            .setName('ping')
            .setDescription('Who to notify')
            .addChoices(
              { name: 'Nobody', value: 'none' },
              { name: 'Event Alerts (opt-in)', value: 'event_alerts' },
              { name: 'Everyone (admins only)', value: 'everyone' },
            ),
        )
        .toJSON(),
      execute: (i) => announceCommand(i),
    },
    {
      name: 'stats',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('Community statistics')
        .setDMPermission(false)
        .toJSON(),
      execute: statsCommand,
    },
    {
      name: 'health',
      level: 'admin',
      data: new SlashCommandBuilder()
        .setName('health')
        .setDescription('Admin: bot health, permissions and configuration checks')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .toJSON(),
      execute: healthCommand,
    },
    {
      name: 'backup',
      level: 'admin',
      data: new SlashCommandBuilder()
        .setName('backup')
        .setDescription('Admin: back up the database and guild configuration on the server')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .toJSON(),
      execute: backupCommand,
    },
    {
      name: 'help',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('How to use REBORN Bot')
        .setDMPermission(false)
        .toJSON(),
      async execute(i) {
        const e = brandEmbed('REBORN Bot', 'Commands available to you:');
        for (const section of HELP)
          if (hasLevel(i, section.level))
            e.addFields({
              name: section.level === 'member' ? 'Everyone' : `Team · ${section.level}`,
              value: section.lines.join('\n'),
            });
        e.addFields({
          name: 'Safety',
          value: 'REBORN never asks for seed phrases, private keys, wallet connections or payments.',
        });
        await i.reply({ flags: MessageFlags.Ephemeral, embeds: [e] });
      },
    },
  ],
  components: [
    {
      prefix: CID.setupApply,
      level: 'admin',
      handle: (i, a, ctx) => setupApply(i as ButtonInteraction, a, ctx),
    },
    {
      prefix: CID.announceModal,
      level: 'community',
      handle: (i, a, ctx) => announceSubmit(i as ModalSubmitInteraction, a, ctx),
    },
  ],
};
