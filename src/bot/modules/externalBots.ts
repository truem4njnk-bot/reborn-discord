import {
  AuditLogEvent,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { EXTERNAL_BOTS, type ExternalBotSpec } from '../../config/externalBots.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed } from '../core/embeds.js';
import { roleId } from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';

export interface BotHealth {
  key: string;
  name: string;
  userId: string;
  present: boolean;
  integrationRole: 'assigned' | 'missing' | 'not-configured' | 'n/a';
  administrator: boolean;
  status: string;
}

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
] as const;

export async function inspectBot(ctx: BotContext, guild: Guild, spec: ExternalBotSpec): Promise<BotHealth> {
  const userId = ctx.config.get(guild.id).externalBots.ids[spec.key];
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  const intRole = roleId(ctx, spec.roleKey);
  const health: BotHealth = {
    key: spec.key,
    name: spec.name,
    userId,
    present: Boolean(member),
    integrationRole: !member
      ? 'n/a'
      : !intRole
        ? 'not-configured'
        : member.roles.cache.has(intRole)
          ? 'assigned'
          : 'missing',
    administrator: Boolean(member?.permissions.has(PermissionFlagsBits.Administrator)),
    status: member
      ? ctx.env.ENABLE_PRESENCE_INTENT
        ? (member.presence?.status ?? 'offline')
        : 'present (presence not tracked)'
      : 'not in server',
  };
  if (member && intRole && health.integrationRole === 'missing') {
    await member.roles
      .add(intRole, `REBORN: scoped integration role for ${spec.name}`)
      .then(() => (health.integrationRole = 'assigned'))
      .catch((err) => ctx.logger.warn({ err, bot: spec.key }, 'could not assign integration role'));
  }
  return health;
}

/** Compares with the last stored state and alerts #bot-status only on changes (no notification noise). */
export async function monitorExternalBots(ctx: BotContext): Promise<BotHealth[]> {
  const guild = await ctx.client.guilds.fetch(ctx.env.DISCORD_GUILD_ID);
  const results: BotHealth[] = [];
  for (const spec of EXTERNAL_BOTS) {
    const h = await inspectBot(ctx, guild, spec);
    results.push(h);
    const prev = ctx.db
      .prepare('SELECT present, status FROM external_bots WHERE guild_id = ? AND bot_key = ?')
      .get(guild.id, spec.key) as { present: number; status: string | null } | undefined;
    const now = Date.now();
    const changed =
      !prev ||
      prev.present !== Number(h.present) ||
      (ctx.env.ENABLE_PRESENCE_INTENT && prev.status !== h.status);
    ctx.db
      .prepare(
        `INSERT INTO external_bots (guild_id, bot_key, user_id, present, status, last_seen_at, last_change_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id, bot_key) DO UPDATE SET user_id = excluded.user_id, present = excluded.present, status = excluded.status,
         last_seen_at = CASE WHEN excluded.present = 1 THEN excluded.last_seen_at ELSE external_bots.last_seen_at END,
         last_change_at = CASE WHEN ? THEN excluded.last_change_at ELSE external_bots.last_change_at END`,
      )
      .run(guild.id, spec.key, h.userId, Number(h.present), h.status, now, now, changed ? 1 : 0);
    if (changed && prev) {
      await ctx.logs.send(
        'bot_status',
        logEmbed(
          `${spec.name}: ${h.present ? (h.status === 'offline' ? 'offline' : 'available') : 'removed from server'}`,
          [
            ['Status', h.status],
            ['Fallback', spec.outagePlan[0] ?? '—'],
          ],
        ),
      );
    }
    if (h.administrator) {
      const key = `adminwarn:${spec.key}`;
      const warned = ctx.db.prepare('SELECT 1 FROM scheduled_jobs WHERE id = ?').get(key);
      if (!warned) {
        ctx.db.prepare('INSERT OR REPLACE INTO scheduled_jobs (id, last_run_at) VALUES (?, ?)').run(key, now);
        await ctx.logs.send(
          'bot_status',
          logEmbed(`${spec.name} has Administrator`, [
            [
              'Risk',
              'Administrator bypasses every channel restriction. REBORN recommends the scoped permission set in docs/EXTERNAL_BOTS.md.',
            ],
            ['Action', 'Review in Server Settings → Roles. This alert is shown once.'],
          ]),
        );
      }
    }
  }
  return results;
}

async function onBotJoin(ctx: BotContext, member: GuildMember) {
  if (!member.user.bot || member.guild.id !== ctx.env.DISCORD_GUILD_ID || member.id === ctx.client.user?.id)
    return;
  const ids = ctx.config.get(member.guild.id).externalBots.ids;
  const spec = EXTERNAL_BOTS.find((b) => ids[b.key] === member.id);
  if (spec) {
    await inspectBot(ctx, member.guild, spec);
    await ctx.logs.send(
      'bot_status',
      logEmbed(`${spec.name} joined`, [
        ['Purpose', spec.purpose],
        ['Integration role', 'Assigned automatically if configured'],
      ]),
    );
    return;
  }
  if (!ctx.config.get(member.guild.id).externalBots.alertOnUnknownBots) return;
  let addedBy = 'Unknown (needs View Audit Log)';
  try {
    const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 });
    const entry = logs.entries.find((e) => e.targetId === member.id);
    if (entry?.executorId) addedBy = `<@${entry.executorId}>`;
  } catch {
    /* optional */
  }
  const dangerous = DANGEROUS.filter((p) => member.permissions.has(p)).length > 0;
  const embed = logEmbed('Unapproved bot added', [
    ['Bot', `<@${member.id}> (${member.id})`],
    ['Added by', addedBy],
    ['High-risk permissions', dangerous ? 'Yes: review immediately' : 'No'],
    ['Note', 'Not in the REBORN integration registry. Remove it or add it to the registry after review.'],
  ]);
  await ctx.logs.send('bot_status', embed);
  await ctx.logs.send('mod_queue', embed);
}

export const externalBotsModule: BotModule = {
  name: 'externalBots',
  register(ctx) {
    ctx.client.on(
      'guildMemberAdd',
      (m) => void onBotJoin(ctx, m).catch((err) => ctx.logger.error({ err }, 'bot join handler failed')),
    );
  },
  jobs: [
    {
      id: 'external-bot-monitor',
      everyMs: 5 * 60_000,
      run: async (ctx) => {
        if (ctx.config.get(ctx.env.DISCORD_GUILD_ID).externalBots.monitor) await monitorExternalBots(ctx);
      },
    },
  ],
  commands: [
    {
      name: 'bots',
      level: 'admin',
      data: new SlashCommandBuilder()
        .setName('bots')
        .setDescription('Admin: status of REBORN Bot and integrated third-party bots')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .toJSON(),
      async execute(i, ctx) {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const results = await monitorExternalBots(ctx);
        const e = brandEmbed('Integrations');
        for (const h of results) {
          const spec = EXTERNAL_BOTS.find((b) => b.key === h.key)!;
          e.addFields({
            name: h.name,
            value: [
              `Status: ${h.status}`,
              `Integration role: ${h.integrationRole}`,
              `Administrator: ${h.administrator ? 'yes (not recommended)' : 'no'}`,
              `Role: ${spec.purpose}`,
            ].join('\n'),
          });
        }
        e.addFields({
          name: 'Responsibilities',
          value:
            'AutoMod: keyword/spam/mention blocks · REBORN Bot: links, invites, rate, warnings, tickets, join-rate raids · Wick: anti-nuke · Statbot: dashboards · DISBOARD: listing (manual bumps)',
        });
        await i.editReply({ embeds: [e] });
      },
    },
  ],
};
