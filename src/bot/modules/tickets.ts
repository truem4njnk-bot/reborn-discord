import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
  type ModalSubmitInteraction,
  type RepliableInteraction,
  type ThreadChannel,
} from 'discord.js';
import { faqEmbed } from '../../config/blueprint/content.js';
import { CID } from '../../config/customIds.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed, sanitize } from '../core/embeds.js';
import { hasLevel } from '../core/guards.js';
import { requireChannelId, roleId, str } from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { renderTranscript, type TranscriptMessage } from '../lib/transcript.js';

export const TICKET_TYPES = {
  general: 'General support',
  bug: 'Bug report',
  marketplace: 'Marketplace inquiry',
  scam: 'Scam report',
} as const;
export type TicketType = keyof typeof TICKET_TYPES;

export function isTicketType(v: string): v is TicketType {
  return Object.hasOwn(TICKET_TYPES, v);
}

interface TicketRow {
  id: number;
  channel_id: string | null;
  opener_id: string;
  type: TicketType;
  subject: string;
  status: string;
}

function openCount(ctx: BotContext, guildId: string, userId: string): number {
  return (
    ctx.db
      .prepare("SELECT COUNT(*) AS n FROM tickets WHERE guild_id = ? AND opener_id = ? AND status = 'open'")
      .get(guildId, userId) as { n: number }
  ).n;
}

function ticketByChannel(ctx: BotContext, channelId: string): TicketRow | undefined {
  return ctx.db.prepare('SELECT * FROM tickets WHERE channel_id = ?').get(channelId) as TicketRow | undefined;
}

async function showModal(
  i: RepliableInteraction & { showModal: ButtonInteraction['showModal'] },
  type: string,
  ctx: BotContext,
) {
  if (!isTicketType(type)) throw new UserError('Unknown ticket type.');
  const max = ctx.config.get(i.guildId!).tickets.maxOpenPerUser;
  if (openCount(ctx, i.guildId!, i.user.id) >= max)
    throw new UserError('You already have an open ticket. Please continue there, or close it first.');
  const modal = new ModalBuilder()
    .setCustomId(`${CID.ticketModal}:${type}`)
    .setTitle(TICKET_TYPES[type])
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('subject')
          .setLabel('Subject')
          .setStyle(TextInputStyle.Short)
          .setMinLength(5)
          .setMaxLength(100)
          .setRequired(true),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('details')
          .setLabel(type === 'scam' ? 'What happened? Include usernames/IDs and links' : 'Details')
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(20)
          .setMaxLength(1500)
          .setPlaceholder('Never share seed phrases, private keys or passwords.')
          .setRequired(true),
      ),
    );
  await i.showModal(modal);
}

async function createTicket(i: ModalSubmitInteraction, type: string, ctx: BotContext) {
  if (!isTicketType(type)) throw new UserError('Unknown ticket type.');
  const guildId = i.guildId!;
  const subject = str(i.fields.getTextInputValue('subject'), 100, 'Subject', 5);
  const details = str(i.fields.getTextInputValue('details'), 1500, 'Details', 20);
  if (openCount(ctx, guildId, i.user.id) >= ctx.config.get(guildId).tickets.maxOpenPerUser)
    throw new UserError('You already have an open ticket.');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const parent = await ctx.client.channels.fetch(requireChannelId(ctx, 'support'));
  if (!parent || parent.type !== ChannelType.GuildText)
    throw new UserError('Ticket channel is misconfigured.');

  const res = ctx.db
    .prepare(
      "INSERT INTO tickets (guild_id, opener_id, type, subject, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)",
    )
    .run(guildId, i.user.id, type, subject, Date.now());
  const ticketId = Number(res.lastInsertRowid);
  let thread: ThreadChannel;
  try {
    thread = await parent.threads.create({
      name: `ticket-${String(ticketId).padStart(4, '0')}-${type}`,
      type: ChannelType.PrivateThread,
      invitable: false,
      autoArchiveDuration: 10080,
      reason: `Ticket #${ticketId} by ${i.user.id}`,
    });
    await thread.members.add(i.user.id);
  } catch (err) {
    ctx.db.prepare("UPDATE tickets SET status = 'failed' WHERE id = ?").run(ticketId);
    ctx.logger.error({ err }, 'ticket thread creation failed');
    throw new UserError('Could not create your ticket. Please try again or contact a moderator.');
  }
  ctx.db.prepare('UPDATE tickets SET channel_id = ? WHERE id = ?').run(thread.id, ticketId);

  await thread.send({
    content: `<@${i.user.id}>`,
    allowedMentions: { users: [i.user.id] },
    embeds: [
      brandEmbed(`Ticket #${ticketId} · ${TICKET_TYPES[type]}`, sanitize(details))
        .addFields({ name: 'Subject', value: sanitize(subject) })
        .addFields({
          name: 'What happens next',
          value:
            'A team member will reply here. Only you and the team can see this thread. Never share seed phrases, private keys or passwords.',
        }),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(CID.ticketClaim).setLabel('Claim').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(CID.ticketClose)
          .setLabel('Close ticket')
          .setStyle(ButtonStyle.Danger),
      ),
    ],
  });

  const notice = logEmbed(`New ticket #${ticketId}`, [
    ['Type', TICKET_TYPES[type]],
    ['Opened by', `<@${i.user.id}> (${i.user.id})`],
    ['Subject', sanitize(subject)],
    ['Thread', `<#${thread.id}>`],
  ]);
  await ctx.logs.send('ticket_log', notice);
  if (type === 'scam') {
    const mod = roleId(ctx, 'moderator');
    await ctx.logs.send('mod_queue', {
      content: mod ? `<@&${mod}> scam report needs attention` : 'Scam report needs attention',
      allowedMentions: { roles: mod ? [mod] : [] },
      embeds: [notice],
    });
  }
  await i.editReply(`Ticket created: <#${thread.id}>`);
}

async function fetchAllMessages(thread: ThreadChannel, limit = 2000): Promise<Message[]> {
  const out: Message[] = [];
  let before: string | undefined;
  while (out.length < limit) {
    const batch = await thread.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    out.push(...batch.values());
    before = batch.last()!.id;
    if (batch.size < 100) break;
  }
  return out.reverse();
}

export async function closeTicket(
  ctx: BotContext,
  thread: ThreadChannel,
  closedBy: string,
  reason: string,
): Promise<void> {
  const ticket = ticketByChannel(ctx, thread.id);
  if (!ticket || ticket.status !== 'open') throw new UserError('This is not an open ticket.');
  const messages = await fetchAllMessages(thread);
  const opener = await ctx.client.users.fetch(ticket.opener_id).catch(() => null);
  const transcript = renderTranscript(
    {
      ticketId: ticket.id,
      subject: ticket.subject,
      type: TICKET_TYPES[ticket.type],
      opener: `${opener?.tag ?? 'unknown'} (${ticket.opener_id})`,
    },
    messages.map((m): TranscriptMessage => ({
      authorTag: m.author.tag,
      authorId: m.author.id,
      createdAt: m.createdTimestamp,
      content: m.content,
      attachments: [...m.attachments.values()].map((a) => a.url),
      embeds: m.embeds.length,
    })),
  );
  const dir = join(dirname(ctx.env.DATABASE_PATH), 'transcripts');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `ticket-${String(ticket.id).padStart(4, '0')}.txt`);
  writeFileSync(file, transcript, { mode: 0o600 });
  ctx.db
    .prepare(
      "UPDATE tickets SET status = 'closed', closed_at = ?, closed_by = ?, close_reason = ?, transcript_path = ? WHERE id = ?",
    )
    .run(Date.now(), closedBy, reason, file, ticket.id);

  await ctx.logs.send('ticket_log', {
    embeds: [
      logEmbed(`Ticket #${ticket.id} closed`, [
        ['Type', TICKET_TYPES[ticket.type]],
        ['Opened by', `<@${ticket.opener_id}>`],
        ['Closed by', `<@${closedBy}>`],
        ['Reason', sanitize(reason)],
        ['Messages', String(messages.length)],
      ]),
    ],
    files: [new AttachmentBuilder(Buffer.from(transcript, 'utf8'), { name: `ticket-${ticket.id}.txt` })],
  });
  await thread.send({
    embeds: [
      brandEmbed(
        'Ticket closed',
        `Closed by <@${closedBy}>. Reason: ${sanitize(reason)}\nNeed more help? Open a new ticket any time.`,
      ),
    ],
  });
  await thread.setLocked(true, 'Ticket closed').catch(() => undefined);
  await thread.setArchived(true, 'Ticket closed').catch(() => undefined);
}

function canManage(i: RepliableInteraction, ticket: TicketRow): boolean {
  return ticket.opener_id === i.user.id || hasLevel(i, 'moderator');
}

async function ticketCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  if (sub === 'open') return showModal(i, i.options.getString('type', true), ctx);
  const thread = i.channel?.isThread() ? i.channel : null;
  const ticket = thread ? ticketByChannel(ctx, thread.id) : undefined;
  if (!thread || !ticket) throw new UserError('Use this command inside a ticket thread.');
  if (sub === 'close') {
    if (!canManage(i, ticket)) throw new UserError('Only the ticket owner or staff can close this ticket.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await closeTicket(ctx, thread, i.user.id, i.options.getString('reason') ?? 'Resolved');
    await i.editReply('Ticket closed and transcript saved.');
    return;
  }
  if (!hasLevel(i, 'moderator')) throw new UserError('Only staff can change ticket members.');
  const user = i.options.getUser('user', true);
  if (sub === 'add') {
    await thread.members.add(user.id);
    await replyEphemeral(i, `Added <@${user.id}> to the ticket.`);
  } else if (sub === 'remove') {
    if (user.id === ticket.opener_id) throw new UserError('The ticket owner cannot be removed.');
    await thread.members.remove(user.id);
    await replyEphemeral(i, `Removed <@${user.id}> from the ticket.`);
  }
}

/** The FAQ panel content as a discord.js embed. */
export function faqEmbedBuilder(): EmbedBuilder {
  const spec = faqEmbed();
  return new EmbedBuilder()
    .setTitle(spec.title!)
    .setColor(spec.color!)
    .addFields(spec.fields!.map((f) => ({ name: f.name, value: f.value })))
    .setFooter({ text: spec.footer! });
}

export const ticketsModule: BotModule = {
  name: 'tickets',
  commands: [
    {
      name: 'ticket',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Private support tickets')
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('open')
            .setDescription('Open a private ticket with the team')
            .addStringOption((o) =>
              o
                .setName('type')
                .setDescription('Ticket type')
                .setRequired(true)
                .addChoices(...Object.entries(TICKET_TYPES).map(([value, name]) => ({ name, value }))),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('close')
            .setDescription('Close this ticket and save a transcript')
            .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(300)),
        )
        .addSubcommand((s) =>
          s
            .setName('add')
            .setDescription('Staff: add a member to this ticket')
            .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
        )
        .addSubcommand((s) =>
          s
            .setName('remove')
            .setDescription('Staff: remove a member from this ticket')
            .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
        )
        .toJSON(),
      execute: ticketCommand,
    },
  ],
  components: [
    {
      // Support panel: FAQ shown privately (formerly the #faq channel).
      prefix: CID.supportFaq,
      level: 'member',
      handle: async (i) => {
        await i.reply({ flags: MessageFlags.Ephemeral, embeds: [faqEmbedBuilder()] });
      },
    },
    {
      prefix: CID.ticketOpen,
      level: 'member',
      handle: async (i, _a, ctx) => {
        if (!i.isStringSelectMenu()) return;
        await showModal(i, i.values[0] ?? '', ctx);
      },
    },
    {
      prefix: CID.ticketModal,
      level: 'member',
      handle: (i, a, ctx) => createTicket(i as ModalSubmitInteraction, a[0] ?? '', ctx),
    },
    {
      prefix: CID.ticketClaim,
      level: 'moderator',
      handle: async (i, _a, ctx) => {
        const ticket = i.channel ? ticketByChannel(ctx, i.channel.id) : undefined;
        if (!ticket || ticket.status !== 'open') throw new UserError('This ticket is not open.');
        await i.reply({
          embeds: [brandEmbed(undefined, `<@${i.user.id}> is handling this ticket.`)],
          allowedMentions: { parse: [] },
        });
        await ctx.logs.send(
          'ticket_log',
          logEmbed(`Ticket #${ticket.id} claimed`, [['By', `<@${i.user.id}>`]]),
        );
      },
    },
    {
      prefix: CID.ticketClose,
      level: 'member',
      handle: async (i, _a, ctx) => {
        const ticket = i.channel ? ticketByChannel(ctx, i.channel.id) : undefined;
        if (!ticket || ticket.status !== 'open') throw new UserError('This ticket is not open.');
        if (!canManage(i, ticket))
          throw new UserError('Only the ticket owner or staff can close this ticket.');
        await i.reply({
          flags: MessageFlags.Ephemeral,
          content: 'Close this ticket? A transcript is saved for the team.',
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setCustomId(CID.ticketCloseConfirm)
                .setLabel('Close ticket')
                .setStyle(ButtonStyle.Danger),
            ),
          ],
        });
      },
    },
    {
      prefix: CID.ticketCloseConfirm,
      level: 'member',
      handle: async (i, _a, ctx) => {
        const thread = i.channel?.isThread() ? i.channel : null;
        const ticket = thread ? ticketByChannel(ctx, thread.id) : undefined;
        if (!thread || !ticket) throw new UserError('This is not a ticket.');
        if (!canManage(i, ticket))
          throw new UserError('Only the ticket owner or staff can close this ticket.');
        await (i as ButtonInteraction).update({ content: 'Closing…', components: [] });
        await closeTicket(
          ctx,
          thread,
          i.user.id,
          ticket.opener_id === i.user.id ? 'Closed by member' : 'Resolved',
        );
      },
    },
  ],
};
