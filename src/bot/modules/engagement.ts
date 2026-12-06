import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type Message,
  type ModalSubmitInteraction,
} from 'discord.js';
import { channelSpec } from '../../config/blueprint/channels.js';
import { CID } from '../../config/customIds.js';
import { dayKey } from '../../core/db.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed, sanitize, truncate } from '../core/embeds.js';
import {
  bumpDaily,
  channelId,
  fetchMember,
  optionalUrl,
  recordEvent,
  requireChannelId,
  roleId,
  str,
} from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { computeAward } from '../lib/reputation.js';
import { assertFuture, discordTimestamp, parseStartTime } from '../lib/time.js';
import { createForumPost, setStatusTag } from './forumPost.js';

const tagNames = (key: string, includeModerated = false) =>
  (channelSpec(key).forum?.tags ?? []).filter((t) => includeModerated || !t.moderated).map((t) => t.name);

function textInput(
  id: string,
  label: string,
  style: TextInputStyle,
  min: number,
  max: number,
  required = true,
  placeholder?: string,
) {
  const t = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(style)
    .setMinLength(min)
    .setMaxLength(max)
    .setRequired(required);
  if (placeholder) t.setPlaceholder(placeholder);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(t);
}

export function recentSubmissions(
  ctx: BotContext,
  guildId: string,
  userId: string,
  type: string,
  sinceMs: number,
): number {
  return (
    ctx.db
      .prepare(
        'SELECT COUNT(*) AS n FROM submissions WHERE guild_id = ? AND author_id = ? AND type = ? AND created_at > ?',
      )
      .get(guildId, userId, type, Date.now() - sinceMs) as { n: number }
  ).n;
}

function storeSubmission(
  ctx: BotContext,
  guildId: string,
  authorId: string,
  type: string,
  category: string,
  title: string,
  data: unknown,
): number {
  const res = ctx.db
    .prepare(
      "INSERT INTO submissions (guild_id, author_id, type, category, title, data_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)",
    )
    .run(guildId, authorId, type, category, title, JSON.stringify(data), Date.now());
  return Number(res.lastInsertRowid);
}

// ── Suggestions ─────────────────────────────────────────────────────────────────────────────────────────────────
const SUGGESTION_STATUSES = {
  review: 'Under Review',
  planned: 'Planned',
  shipped: 'Shipped',
  declined: 'Declined',
} as const;

interface SuggestionRow {
  id: number;
  author_id: string;
  title: string;
  body: string;
  status: string;
  thread_id: string | null;
  message_id: string | null;
  staff_note: string | null;
}

export function voteTotals(ctx: BotContext, id: number): { up: number; down: number } {
  const rows = ctx.db
    .prepare(
      "SELECT value, COUNT(*) AS n FROM votes WHERE kind = 'suggestion' AND item_id = ? GROUP BY value",
    )
    .all(id) as {
    value: string;
    n: number;
  }[];
  return {
    up: rows.find((r) => r.value === 'up')?.n ?? 0,
    down: rows.find((r) => r.value === 'down')?.n ?? 0,
  };
}

/** One vote per member; pressing the same button again removes the vote, the other button switches it. */
export function castVote(
  ctx: BotContext,
  id: number,
  userId: string,
  value: 'up' | 'down',
): 'added' | 'removed' | 'changed' {
  const existing = ctx.db
    .prepare("SELECT value FROM votes WHERE kind = 'suggestion' AND item_id = ? AND user_id = ?")
    .get(id, userId) as { value: string } | undefined;
  if (existing?.value === value) {
    ctx.db
      .prepare("DELETE FROM votes WHERE kind = 'suggestion' AND item_id = ? AND user_id = ?")
      .run(id, userId);
    return 'removed';
  }
  ctx.db
    .prepare(
      "INSERT INTO votes (kind, item_id, user_id, value, at) VALUES ('suggestion', ?, ?, ?, ?) ON CONFLICT(kind, item_id, user_id) DO UPDATE SET value = excluded.value, at = excluded.at",
    )
    .run(id, userId, value, Date.now());
  return existing ? 'changed' : 'added';
}

function suggestionEmbed(ctx: BotContext, s: SuggestionRow): EmbedBuilder {
  const { up, down } = voteTotals(ctx, s.id);
  const e = brandEmbed(`Suggestion #${s.id} · ${s.title}`, sanitize(s.body)).addFields(
    { name: 'Status', value: s.status, inline: true },
    { name: 'Votes', value: `${up} for · ${down} against`, inline: true },
    { name: 'Proposed by', value: `<@${s.author_id}>`, inline: true },
  );
  if (s.staff_note) e.addFields({ name: 'Team note', value: sanitize(s.staff_note) });
  return e;
}

function voteRow(id: number) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CID.suggestVote}:${id}:up`)
      .setLabel('Support')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${CID.suggestVote}:${id}:down`)
      .setLabel('Against')
      .setStyle(ButtonStyle.Secondary),
  );
}

async function submitSuggestion(i: ModalSubmitInteraction, area: string, ctx: BotContext) {
  const title = str(i.fields.getTextInputValue('title'), 90, 'Title', 5);
  const body = str(i.fields.getTextInputValue('body'), 1500, 'Details', 20);
  if (recentSubmissions(ctx, i.guildId!, i.user.id, 'suggestion', 86_400_000) >= 3)
    throw new UserError('You can submit up to 3 suggestions per day.');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const res = ctx.db
    .prepare(
      "INSERT INTO suggestions (guild_id, author_id, title, body, status, created_at) VALUES (?, ?, ?, ?, 'Open', ?)",
    )
    .run(i.guildId, i.user.id, title, body, Date.now());
  const id = Number(res.lastInsertRowid);
  storeSubmission(ctx, i.guildId!, i.user.id, 'suggestion', area, title, { suggestionId: id });
  const row = ctx.db.prepare('SELECT * FROM suggestions WHERE id = ?').get(id) as unknown as SuggestionRow;
  // Suggestions live in the feedback forum (Suggestion tag); the product area is shown in the embed.
  const thread = await createForumPost(
    ctx,
    'feedback',
    `#${id} ${title}`,
    { embeds: [suggestionEmbed(ctx, row)], components: [voteRow(id)] },
    ['Suggestion'],
  );
  ctx.db
    .prepare('UPDATE suggestions SET thread_id = ?, message_id = ? WHERE id = ?')
    .run(thread.id, thread.id, id);
  await i.editReply(`Suggestion #${id} posted: <#${thread.id}>`);
}

async function vote(i: ButtonInteraction, args: string[], ctx: BotContext) {
  const id = Number(args[0]);
  const value = args[1];
  if (!Number.isInteger(id) || (value !== 'up' && value !== 'down')) throw new UserError('Invalid vote.');
  const s = ctx.db.prepare('SELECT * FROM suggestions WHERE id = ? AND guild_id = ?').get(id, i.guildId) as
    SuggestionRow | undefined;
  if (!s) throw new UserError('Suggestion not found.');
  if (s.status === 'Shipped' || s.status === 'Declined')
    throw new UserError('Voting is closed for this suggestion.');
  const result = castVote(ctx, id, i.user.id, value);
  await i.update({ embeds: [suggestionEmbed(ctx, s)], components: [voteRow(id)] });
  await i.followUp({
    flags: MessageFlags.Ephemeral,
    content: result === 'removed' ? 'Vote removed.' : 'Vote recorded.',
  });
}

async function suggestionStatus(i: ChatInputCommandInteraction, ctx: BotContext) {
  const id = i.options.getInteger('id', true);
  const key = i.options.getString('status', true) as keyof typeof SUGGESTION_STATUSES;
  const status = SUGGESTION_STATUSES[key];
  if (!status) throw new UserError('Invalid status.');
  const note = i.options.getString('note');
  const s = ctx.db.prepare('SELECT * FROM suggestions WHERE id = ? AND guild_id = ?').get(id, i.guildId) as
    SuggestionRow | undefined;
  if (!s || !s.thread_id) throw new UserError('Suggestion not found.');
  ctx.db
    .prepare('UPDATE suggestions SET status = ?, staff_note = ? WHERE id = ?')
    .run(status, note ?? s.staff_note, id);
  const updated = { ...s, status, staff_note: note ?? s.staff_note };
  const thread = await ctx.client.channels.fetch(s.thread_id).catch(() => null);
  if (thread?.isThread()) {
    const starter = await thread.fetchStarterMessage().catch(() => null);
    const closed = status === 'Shipped' || status === 'Declined';
    await starter?.edit({ embeds: [suggestionEmbed(ctx, updated)], components: closed ? [] : [voteRow(id)] });
    await setStatusTag(thread, status, Object.values(SUGGESTION_STATUSES));
    await thread.send({
      content: `<@${s.author_id}> status updated to **${status}**${note ? `: ${sanitize(note)}` : '.'}`,
      allowedMentions: { users: [s.author_id] },
    });
  }
  await replyEphemeral(i, `Suggestion #${id} set to ${status}.`);
}

// ── Showcase & cofounder ────────────────────────────────────────────────────────────────────────────────────────
async function submitShowcase(i: ModalSubmitInteraction, category: string, ctx: BotContext) {
  if (recentSubmissions(ctx, i.guildId!, i.user.id, 'showcase', 86_400_000) >= 1)
    throw new UserError('One showcase per day keeps the forum readable. Try again tomorrow.');
  const name = str(i.fields.getTextInputValue('name'), 80, 'Project name', 2);
  const description = str(i.fields.getTextInputValue('description'), 1200, 'Description', 30);
  const url = optionalUrl(i.fields.getTextInputValue('url'));
  const stack = i.fields.getTextInputValue('stack').trim().slice(0, 200);
  const ask = i.fields.getTextInputValue('ask').trim().slice(0, 300);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const embed = brandEmbed(name, sanitize(description)).addFields({
    name: 'Builder',
    value: `<@${i.user.id}>`,
    inline: true,
  });
  embed.addFields({ name: 'Category', value: category, inline: true });
  if (url) embed.addFields({ name: 'Link', value: url });
  if (stack) embed.addFields({ name: 'Stack', value: sanitize(stack) });
  if (ask) embed.addFields({ name: 'Feedback wanted on', value: sanitize(ask) });
  embed.addFields({ name: 'Note', value: 'Project showcase, not a marketplace listing. Feedback only.' });
  const thread = await createForumPost(ctx, 'showcase', name, { embeds: [embed] }, [category]);
  const id = storeSubmission(ctx, i.guildId!, i.user.id, 'showcase', category, name, { url, stack, ask });
  ctx.db.prepare('UPDATE submissions SET thread_id = ? WHERE id = ?').run(thread.id, id);
  await i.editReply(`Showcase posted: <#${thread.id}>`);
}

async function submitCofounder(i: ModalSubmitInteraction, role: string, ctx: BotContext) {
  if (recentSubmissions(ctx, i.guildId!, i.user.id, 'cofounder', 7 * 86_400_000) >= 1)
    throw new UserError('You can post one cofounder request per week. Update your existing post instead.');
  const project = str(i.fields.getTextInputValue('project'), 80, 'Project', 2);
  const bring = str(i.fields.getTextInputValue('bring'), 600, 'What you bring', 20);
  const need = str(i.fields.getTextInputValue('need'), 600, 'What you need', 20);
  const commitment = i.fields.getTextInputValue('commitment').trim().slice(0, 200);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const embed = brandEmbed(`${project} · looking for ${role.toLowerCase()} cofounder`)
    .addFields(
      { name: 'Posted by', value: `<@${i.user.id}>`, inline: true },
      { name: 'Looking for', value: role, inline: true },
      { name: 'What I bring', value: sanitize(bring) },
      { name: 'What I need', value: sanitize(need) },
    )
    .addFields({ name: 'Stage & commitment', value: sanitize(commitment) || 'Not specified' })
    .addFields({
      name: 'Etiquette',
      value: 'Reply in this post first. Move to DMs only by mutual consent. Never pay to "join" a team.',
    });
  const thread = await createForumPost(ctx, 'networking', `${project} · ${role}`, { embeds: [embed] }, [
    'Find a Cofounder',
  ]);
  const id = storeSubmission(ctx, i.guildId!, i.user.id, 'cofounder', role, project, {
    bring,
    need,
    commitment,
  });
  ctx.db.prepare('UPDATE submissions SET thread_id = ? WHERE id = ?').run(thread.id, id);
  await i.editReply(`Posted: <#${thread.id}>`);
}

// ── Events & AMA ────────────────────────────────────────────────────────────────────────────────────────────────
async function announceEvent(
  ctx: BotContext,
  embed: EmbedBuilder,
  ping: boolean,
  components: ActionRowBuilder<ButtonBuilder>[] = [],
): Promise<Message> {
  // Events are published in the announcements channel (and as native Discord scheduled events).
  const channel = await ctx.client.channels.fetch(requireChannelId(ctx, 'announcements'));
  if (!channel?.isSendable()) throw new UserError('Announcements channel is not available.');
  const alerts = roleId(ctx, 'event_alerts');
  return channel.send({
    content: ping && alerts ? `<@&${alerts}>` : undefined,
    allowedMentions: { roles: ping && alerts ? [alerts] : [] },
    embeds: [embed],
    components,
  });
}

async function eventCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const title = str(i.options.getString('title', true), 100, 'Title', 3);
  const description = str(i.options.getString('description', true), 1000, 'Description', 10);
  const start = parseStartTime(i.options.getString('start', true));
  assertFuture(start);
  const duration = i.options.getInteger('duration') ?? 60;
  const voice = i.options.getChannel('voice');
  const location = i.options.getString('location');
  const ping = i.options.getBoolean('ping') ?? false;
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const event = await i.guild!.scheduledEvents.create({
    name: title,
    description,
    scheduledStartTime: start,
    scheduledEndTime: start + duration * 60_000,
    privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
    ...(voice
      ? {
          entityType:
            voice.type === ChannelType.GuildStageVoice
              ? GuildScheduledEventEntityType.StageInstance
              : GuildScheduledEventEntityType.Voice,
          channel: voice.id,
        }
      : {
          entityType: GuildScheduledEventEntityType.External,
          entityMetadata: { location: (location ?? 'REBORN Discord').slice(0, 100) },
        }),
    reason: `Created by ${i.user.tag}`,
  });
  const embed = brandEmbed(title, sanitize(description)).addFields(
    { name: 'When', value: `${discordTimestamp(start)} (${discordTimestamp(start, 'R')})`, inline: true },
    { name: 'Where', value: voice ? `<#${voice.id}>` : sanitize(location ?? 'REBORN Discord'), inline: true },
    { name: 'RSVP', value: `[Mark as interested](${event.url})` },
  );
  await announceEvent(ctx, embed, ping);
  await i.editReply(`Event created: ${event.url}`);
}

interface AmaRow {
  id: number;
  title: string;
  host_id: string;
  starts_at: number;
  status: string;
  event_id: string | null;
  thread_id: string | null;
}

async function amaCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  if (sub === 'create') {
    const title = str(i.options.getString('title', true), 90, 'Title', 3);
    const host = i.options.getUser('host', true);
    const description = str(i.options.getString('description', true), 800, 'Description', 10);
    const start = parseStartTime(i.options.getString('start', true));
    assertFuture(start);
    const ping = i.options.getBoolean('ping') ?? false;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const res = ctx.db
      .prepare(
        "INSERT INTO ama_sessions (guild_id, title, host_id, starts_at, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)",
      )
      .run(i.guildId, title, host.id, start, Date.now());
    const id = Number(res.lastInsertRowid);
    const event = await i.guild!.scheduledEvents.create({
      name: `AMA · ${title}`.slice(0, 100),
      description: `${description}\nHost: ${host.username}`.slice(0, 1000),
      scheduledStartTime: start,
      scheduledEndTime: start + 60 * 60_000,
      privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
      entityType: GuildScheduledEventEntityType.External,
      entityMetadata: { location: 'REBORN Discord · announcements' },
    });
    const embed = brandEmbed(`AMA · ${title}`, sanitize(description)).addFields(
      { name: 'Host', value: `<@${host.id}>`, inline: true },
      { name: 'When', value: `${discordTimestamp(start)} (${discordTimestamp(start, 'R')})`, inline: true },
      {
        name: 'How it works',
        value: 'Submit questions with the button below. Questions appear in the thread under this message.',
      },
    );
    const msg = await announceEvent(ctx, embed, ping, [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${CID.amaAsk}:${id}`)
          .setLabel('Ask a question')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setURL(event.url).setLabel('Event details').setStyle(ButtonStyle.Link),
      ),
    ]);
    const thread = await msg.startThread({
      name: `AMA questions · ${title}`.slice(0, 100),
      autoArchiveDuration: 10080,
    });
    ctx.db
      .prepare('UPDATE ama_sessions SET event_id = ?, thread_id = ? WHERE id = ?')
      .run(event.id, thread.id, id);
    await i.editReply(`AMA #${id} created.`);
    return;
  }
  const id = i.options.getInteger('id', true);
  const ama = ctx.db
    .prepare('SELECT * FROM ama_sessions WHERE id = ? AND guild_id = ?')
    .get(id, i.guildId) as AmaRow | undefined;
  if (!ama) throw new UserError('AMA not found.');
  if (sub === 'questions') {
    const qs = ctx.db
      .prepare(
        "SELECT id, author_id, question FROM ama_questions WHERE ama_id = ? AND status = 'open' ORDER BY id LIMIT 25",
      )
      .all(id) as {
      id: number;
      author_id: string;
      question: string;
    }[];
    const body = qs.length
      ? qs.map((q) => `**Q${q.id}** <@${q.author_id}>: ${truncate(sanitize(q.question), 180)}`).join('\n')
      : 'No open questions.';
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [brandEmbed(`AMA #${id} · open questions`, body)],
    });
    return;
  }
  if (sub === 'close') {
    ctx.db.prepare("UPDATE ama_sessions SET status = 'closed' WHERE id = ?").run(id);
    if (ama.thread_id) {
      const thread = await ctx.client.channels.fetch(ama.thread_id).catch(() => null);
      if (thread?.isThread()) {
        const starter = await thread.fetchStarterMessage().catch(() => null);
        await starter?.edit({ components: [] }).catch(() => undefined);
        await thread.send({
          embeds: [
            brandEmbed(
              'AMA closed',
              'Thank you for the questions. The thread stays available as an archive.',
            ),
          ],
        });
        await thread.setLocked(true).catch(() => undefined);
      }
    }
    await replyEphemeral(i, `AMA #${id} closed.`);
  }
}

async function amaAsk(i: ButtonInteraction, args: string[]) {
  const id = Number(args[0]);
  if (!Number.isInteger(id)) throw new UserError('Invalid AMA.');
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`${CID.amaModal}:${id}`)
      .setTitle('Ask a question')
      .addComponents(textInput('question', 'Your question', TextInputStyle.Paragraph, 10, 500)),
  );
}

async function amaSubmit(i: ModalSubmitInteraction, args: string[], ctx: BotContext) {
  const id = Number(args[0]);
  const ama = ctx.db
    .prepare('SELECT * FROM ama_sessions WHERE id = ? AND guild_id = ?')
    .get(id, i.guildId) as AmaRow | undefined;
  if (!ama || ama.status !== 'open') throw new UserError('This AMA is no longer taking questions.');
  const n = (
    ctx.db
      .prepare('SELECT COUNT(*) AS n FROM ama_questions WHERE ama_id = ? AND author_id = ?')
      .get(id, i.user.id) as { n: number }
  ).n;
  if (n >= 3) throw new UserError('You can submit up to 3 questions per AMA.');
  const question = str(i.fields.getTextInputValue('question'), 500, 'Question', 10);
  const res = ctx.db
    .prepare(
      "INSERT INTO ama_questions (ama_id, author_id, question, status, created_at) VALUES (?, ?, ?, 'open', ?)",
    )
    .run(id, i.user.id, question, Date.now());
  if (ama.thread_id) {
    const thread = await ctx.client.channels.fetch(ama.thread_id).catch(() => null);
    if (thread?.isSendable())
      await thread.send({
        embeds: [
          brandEmbed(`Q${res.lastInsertRowid}`, sanitize(question)).setFooter({
            text: `Asked by ${i.user.username}`,
          }),
        ],
      });
  }
  await replyEphemeral(i, 'Question submitted.');
}

// ── Reputation & activity ───────────────────────────────────────────────────────────────────────────────────────
const lastHashes = new Map<string, string>();

interface RepRow {
  points: number;
  last_award_at: number;
  day: string;
  day_points: number;
}

async function trackActivity(ctx: BotContext, message: Message) {
  if (!message.inGuild() || message.author.bot || message.guildId !== ctx.env.DISCORD_GUILD_ID) return;
  const guildId = message.guildId;
  bumpDaily(ctx.db, guildId, 'messages');
  ctx.db
    .prepare(
      'INSERT INTO user_activity (guild_id, user_id, day, messages) VALUES (?, ?, ?, 1) ON CONFLICT(guild_id, user_id, day) DO UPDATE SET messages = messages + 1',
    )
    .run(guildId, message.author.id, dayKey());
  const cfg = ctx.config.get(guildId).reputation;
  if (!cfg.enabled) return;
  const parent = message.channel.isThread() ? message.channel.parentId : null;
  const excluded = new Set([...cfg.excludedChannels, channelId(ctx, 'bump')].filter(Boolean) as string[]);
  if (excluded.has(message.channelId) || (parent && excluded.has(parent))) return;
  const row = (ctx.db
    .prepare(
      'SELECT points, last_award_at, day, day_points FROM reputation WHERE guild_id = ? AND user_id = ?',
    )
    .get(guildId, message.author.id) as RepRow | undefined) ?? {
    points: 0,
    last_award_at: 0,
    day: '',
    day_points: 0,
  };
  const key = `${guildId}:${message.author.id}`;
  const result = computeAward(
    { points: row.points, lastAwardAt: row.last_award_at, day: row.day, dayPoints: row.day_points },
    message.content,
    Date.now(),
    cfg,
    lastHashes.get(key),
  );
  lastHashes.set(key, result.hash);
  if (lastHashes.size > 50_000) lastHashes.clear();
  if (!result.award) return;
  const today = dayKey();
  const points = row.points + result.award;
  ctx.db
    .prepare(
      `INSERT INTO reputation (guild_id, user_id, points, last_award_at, day, day_points) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET points = excluded.points, last_award_at = excluded.last_award_at, day = excluded.day, day_points = excluded.day_points`,
    )
    .run(
      guildId,
      message.author.id,
      points,
      Date.now(),
      today,
      (row.day === today ? row.day_points : 0) + result.award,
    );
  if (points === cfg.communityMemberThreshold) {
    const id = roleId(ctx, 'community_member');
    const member = message.member ?? (await fetchMember(message.guild, message.author.id));
    if (id && member && !member.roles.cache.has(id)) {
      await member.roles
        .add(id, `Reputation threshold reached (${points})`)
        .catch((err) => ctx.logger.warn({ err }, 'grant community member failed'));
      recordEvent(ctx.db, guildId, member.id, 'community_member', { points });
      await ctx.logs.send(
        'member_log',
        logEmbed('Community Member earned', [
          ['Member', `<@${member.id}>`],
          ['Points', String(points)],
        ]),
      );
    }
  }
}

async function repCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  if (sub === 'top') {
    const rows = ctx.db
      .prepare('SELECT user_id, points FROM reputation WHERE guild_id = ? ORDER BY points DESC LIMIT 10')
      .all(i.guildId) as {
      user_id: string;
      points: number;
    }[];
    const body = rows.length
      ? rows.map((r, n) => `${n + 1}. <@${r.user_id}> · ${r.points}`).join('\n')
      : 'No activity yet.';
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [brandEmbed('Most helpful members', body)],
      allowedMentions: { parse: [] },
    });
    return;
  }
  const user = i.options.getUser('user') ?? i.user;
  const row = ctx.db
    .prepare('SELECT points FROM reputation WHERE guild_id = ? AND user_id = ?')
    .get(i.guildId, user.id) as { points: number } | undefined;
  const cfg = ctx.config.get(i.guildId!).reputation;
  const points = row?.points ?? 0;
  await i.reply({
    flags: MessageFlags.Ephemeral,
    embeds: [
      brandEmbed(
        `Reputation · ${user.username}`,
        `**${points}** points. Community Member unlocks at ${cfg.communityMemberThreshold}.\nPoints come from genuine conversation: at most one per ${cfg.cooldownSeconds}s, ${cfg.dailyCap} per day, no points for short, repeated or link-only messages.`,
      ),
    ],
  });
}

// ── Early supporters ────────────────────────────────────────────────────────────────────────────────────────────
async function supporterCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  const id = roleId(ctx, 'early_supporter');
  if (!id) throw new UserError('Early Supporter role is not set up.');
  if (sub === 'list') {
    const role = await i.guild!.roles.fetch(id);
    const members = role ? [...role.members.values()] : [];
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        brandEmbed(
          `Early Supporters · ${members.length}`,
          members
            .slice(0, 50)
            .map((m) => `<@${m.id}>`)
            .join(' ') || 'None yet.',
        ),
      ],
    });
    return;
  }
  const user = i.options.getUser('user', true);
  const member = await fetchMember(i.guild!, user.id);
  if (!member) throw new UserError('Member not found.');
  if (sub === 'grant') {
    await member.roles.add(id, `Early Supporter granted by ${i.user.tag}`);
    recordEvent(ctx.db, i.guildId!, member.id, 'early_supporter', { by: i.user.id });
    const note = i.options.getString('note');
    const general = channelId(ctx, 'general');
    if (i.options.getBoolean('announce') && general) {
      const ch = await ctx.client.channels.fetch(general);
      if (ch?.isSendable())
        await ch.send({
          embeds: [
            brandEmbed(
              'Early Supporter',
              `Thank you <@${member.id}> for helping build REBORN from day one.${note ? `\n${sanitize(note)}` : ''}`,
            ),
          ],
          allowedMentions: { users: [member.id] },
        });
    }
    await ctx.logs.send(
      'member_log',
      logEmbed('Early Supporter granted', [
        ['Member', `<@${member.id}>`],
        ['By', `<@${i.user.id}>`],
      ]),
    );
    await replyEphemeral(i, `Granted Early Supporter to <@${member.id}>.`);
  } else {
    await member.roles.remove(id, `Early Supporter revoked by ${i.user.tag}`);
    await ctx.logs.send(
      'member_log',
      logEmbed('Early Supporter revoked', [
        ['Member', `<@${member.id}>`],
        ['By', `<@${i.user.id}>`],
      ]),
    );
    await replyEphemeral(i, `Revoked Early Supporter from <@${member.id}>.`);
  }
}

// ── Feedback ────────────────────────────────────────────────────────────────────────────────────────────────────
async function submitFeedback(i: ModalSubmitInteraction, ctx: BotContext) {
  if (recentSubmissions(ctx, i.guildId!, i.user.id, 'feedback', 86_400_000) >= 3)
    throw new UserError('You can send up to 3 private feedback notes per day.');
  const topic = str(i.fields.getTextInputValue('topic'), 80, 'Topic', 3);
  const body = str(i.fields.getTextInputValue('body'), 1500, 'Feedback', 10);
  storeSubmission(ctx, i.guildId!, i.user.id, 'feedback', 'private', topic, {});
  await ctx.logs.send(
    'private_feedback',
    logEmbed(`Feedback · ${sanitize(topic)}`, [['From', `<@${i.user.id}> (${i.user.id})`]], sanitize(body)),
  );
  await replyEphemeral(i, 'Thank you. Your feedback was sent privately to the REBORN team.');
}

const AREA_CHOICES = ['Marketplace', 'Listings', 'Trust & Safety', 'UX', 'Integrations'];
/** Partner types for /cofounder. Order is part of already-issued modal IDs: append only. */
export const COFOUNDER_ROLES = ['Technical', 'Business', 'Design', 'Growth'];

export const engagementModule: BotModule = {
  name: 'engagement',
  register(ctx) {
    ctx.client.on(
      'messageCreate',
      (m) => void trackActivity(ctx, m).catch((err) => ctx.logger.error({ err }, 'activity tracking failed')),
    );
  },
  commands: [
    {
      name: 'suggest',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('suggest')
        .setDescription('Propose a feature for REBORN')
        .setDMPermission(false)
        .addStringOption((o) =>
          o
            .setName('area')
            .setDescription('Product area')
            .setRequired(true)
            .addChoices(...AREA_CHOICES.map((a) => ({ name: a, value: a }))),
        )
        .toJSON(),
      async execute(i) {
        const area = i.options.getString('area', true);
        if (!AREA_CHOICES.includes(area)) throw new UserError('Invalid area.');
        await i.showModal(
          new ModalBuilder()
            .setCustomId(`${CID.suggestModal}:${AREA_CHOICES.indexOf(area)}`)
            .setTitle('New suggestion')
            .addComponents(
              textInput('title', 'Title', TextInputStyle.Short, 5, 90),
              textInput(
                'body',
                'What problem does it solve? How should it work?',
                TextInputStyle.Paragraph,
                20,
                1500,
              ),
            ),
        );
      },
    },
    {
      name: 'suggestion',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('suggestion')
        .setDescription('Team: update a suggestion')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('status')
            .setDescription('Set the status of a suggestion')
            .addIntegerOption((o) =>
              o.setName('id').setDescription('Suggestion ID').setRequired(true).setMinValue(1),
            )
            .addStringOption((o) =>
              o
                .setName('status')
                .setDescription('New status')
                .setRequired(true)
                .addChoices(...Object.entries(SUGGESTION_STATUSES).map(([value, name]) => ({ name, value }))),
            )
            .addStringOption((o) =>
              o.setName('note').setDescription('Public note for the community').setMaxLength(500),
            ),
        )
        .toJSON(),
      execute: suggestionStatus,
    },
    {
      name: 'showcase',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('showcase')
        .setDescription('Show a project you built')
        .setDMPermission(false)
        .addStringOption((o) =>
          o
            .setName('category')
            .setDescription('Category')
            .setRequired(true)
            .addChoices(...tagNames('showcase').map((t) => ({ name: t, value: t }))),
        )
        .toJSON(),
      async execute(i) {
        const category = i.options.getString('category', true);
        if (!tagNames('showcase').includes(category)) throw new UserError('Invalid category.');
        await i.showModal(
          new ModalBuilder()
            .setCustomId(`${CID.showcaseModal}:${tagNames('showcase').indexOf(category)}`)
            .setTitle('Project showcase')
            .addComponents(
              textInput('name', 'Project name', TextInputStyle.Short, 2, 80),
              textInput('description', 'What it is and who it is for', TextInputStyle.Paragraph, 30, 1200),
              textInput('url', 'Link (https://, optional)', TextInputStyle.Short, 0, 200, false),
              textInput('stack', 'Stack (optional)', TextInputStyle.Short, 0, 200, false),
              textInput('ask', 'What feedback do you want? (optional)', TextInputStyle.Short, 0, 300, false),
            ),
        );
      },
    },
    {
      name: 'cofounder',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('cofounder')
        .setDescription('Find a cofounder or partner')
        .setDMPermission(false)
        .addStringOption((o) =>
          o
            .setName('looking_for')
            .setDescription('Type of partner')
            .setRequired(true)
            .addChoices(...COFOUNDER_ROLES.map((t) => ({ name: t, value: t }))),
        )
        .toJSON(),
      async execute(i) {
        const role = i.options.getString('looking_for', true);
        if (!COFOUNDER_ROLES.includes(role)) throw new UserError('Invalid option.');
        await i.showModal(
          new ModalBuilder()
            .setCustomId(`${CID.cofounderModal}:${COFOUNDER_ROLES.indexOf(role)}`)
            .setTitle('Find a cofounder')
            .addComponents(
              textInput('project', 'Project name', TextInputStyle.Short, 2, 80),
              textInput('bring', 'What you bring', TextInputStyle.Paragraph, 20, 600),
              textInput('need', 'What you need', TextInputStyle.Paragraph, 20, 600),
              textInput('commitment', 'Stage and expected commitment', TextInputStyle.Short, 0, 200, false),
            ),
        );
      },
    },
    {
      name: 'poll',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('poll')
        .setDescription('Team: create a community poll (native Discord poll)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addStringOption((o) =>
          o.setName('question').setDescription('Question').setRequired(true).setMaxLength(300),
        )
        .addStringOption((o) =>
          o
            .setName('options')
            .setDescription('2-10 answers separated by |')
            .setRequired(true)
            .setMaxLength(600),
        )
        .addIntegerOption((o) =>
          o.setName('hours').setDescription('Duration in hours (1-168)').setMinValue(1).setMaxValue(168),
        )
        .addBooleanOption((o) => o.setName('multiple').setDescription('Allow multiple answers'))
        .toJSON(),
      async execute(i) {
        const question = str(i.options.getString('question', true), 300, 'Question', 5);
        const answers = i.options
          .getString('options', true)
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        if (answers.length < 2 || answers.length > 10)
          throw new UserError('Provide between 2 and 10 answers separated by |.');
        if (answers.some((a) => a.length > 55))
          throw new UserError('Each answer must be at most 55 characters.');
        if (!i.channel?.isSendable()) throw new UserError('I cannot post here.');
        await i.channel.send({
          poll: {
            question: { text: question },
            answers: answers.map((text) => ({ text })),
            duration: i.options.getInteger('hours') ?? 24,
            allowMultiselect: i.options.getBoolean('multiple') ?? false,
          },
          allowedMentions: { parse: [] },
        });
        await replyEphemeral(i, 'Poll posted.');
      },
    },
    {
      name: 'event',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('event')
        .setDescription('Team: create a server event and announce it')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addStringOption((o) =>
          o.setName('title').setDescription('Title').setRequired(true).setMaxLength(100),
        )
        .addStringOption((o) =>
          o.setName('start').setDescription('Start: "2026-12-10 18:00" (UTC) or "in 2h"').setRequired(true),
        )
        .addStringOption((o) =>
          o.setName('description').setDescription('Description').setRequired(true).setMaxLength(1000),
        )
        .addIntegerOption((o) =>
          o.setName('duration').setDescription('Minutes (default 60)').setMinValue(15).setMaxValue(720),
        )
        .addChannelOption((o) =>
          o
            .setName('voice')
            .setDescription('Voice or stage channel')
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice),
        )
        .addStringOption((o) =>
          o.setName('location').setDescription('External location, e.g. X Spaces link').setMaxLength(100),
        )
        .addBooleanOption((o) =>
          o.setName('ping').setDescription('Ping members who opted in to Event Alerts'),
        )
        .toJSON(),
      execute: eventCommand,
    },
    {
      name: 'ama',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('ama')
        .setDescription('Team: AMA sessions')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('create')
            .setDescription('Schedule an AMA with question submissions')
            .addStringOption((o) =>
              o.setName('title').setDescription('Title').setRequired(true).setMaxLength(90),
            )
            .addUserOption((o) => o.setName('host').setDescription('Host').setRequired(true))
            .addStringOption((o) =>
              o
                .setName('start')
                .setDescription('Start: "2026-12-10 18:00" (UTC) or "in 2d"')
                .setRequired(true),
            )
            .addStringOption((o) =>
              o.setName('description').setDescription('Description').setRequired(true).setMaxLength(800),
            )
            .addBooleanOption((o) => o.setName('ping').setDescription('Ping Event Alerts')),
        )
        .addSubcommand((s) =>
          s
            .setName('questions')
            .setDescription('List open questions')
            .addIntegerOption((o) =>
              o.setName('id').setDescription('AMA ID').setRequired(true).setMinValue(1),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('close')
            .setDescription('Close question submissions')
            .addIntegerOption((o) =>
              o.setName('id').setDescription('AMA ID').setRequired(true).setMinValue(1),
            ),
        )
        .toJSON(),
      execute: amaCommand,
    },
    {
      name: 'supporter',
      level: 'community',
      data: new SlashCommandBuilder()
        .setName('supporter')
        .setDescription('Team: Early Supporter recognition')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('grant')
            .setDescription('Grant Early Supporter')
            .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
            .addBooleanOption((o) =>
              o.setName('announce').setDescription('Thank them publicly in the general channel'),
            )
            .addStringOption((o) =>
              o.setName('note').setDescription('Public thank-you note').setMaxLength(300),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('revoke')
            .setDescription('Revoke Early Supporter')
            .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
        )
        .addSubcommand((s) => s.setName('list').setDescription('List Early Supporters'))
        .toJSON(),
      execute: supporterCommand,
    },
    {
      name: 'rep',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('rep')
        .setDescription('Community reputation')
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('view')
            .setDescription('View reputation')
            .addUserOption((o) => o.setName('user').setDescription('Member')),
        )
        .addSubcommand((s) => s.setName('top').setDescription('Most helpful members'))
        .toJSON(),
      execute: repCommand,
    },
    {
      name: 'feedback',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('feedback')
        .setDescription('Send private feedback to the REBORN team')
        .setDMPermission(false)
        .toJSON(),
      async execute(i) {
        await i.showModal(
          new ModalBuilder()
            .setCustomId(CID.feedbackModal)
            .setTitle('Private feedback')
            .addComponents(
              textInput('topic', 'Topic', TextInputStyle.Short, 3, 80),
              textInput('body', 'Your feedback', TextInputStyle.Paragraph, 10, 1500),
            ),
        );
      },
    },
  ],
  components: [
    {
      prefix: CID.suggestModal,
      level: 'member',
      handle: (i, a, ctx) =>
        submitSuggestion(i as ModalSubmitInteraction, AREA_CHOICES[Number(a[0])] ?? 'UX', ctx),
    },
    { prefix: CID.suggestVote, level: 'member', handle: (i, a, ctx) => vote(i as ButtonInteraction, a, ctx) },
    {
      prefix: CID.showcaseModal,
      level: 'member',
      handle: (i, a, ctx) =>
        submitShowcase(i as ModalSubmitInteraction, tagNames('showcase')[Number(a[0])] ?? 'Other', ctx),
    },
    {
      prefix: CID.cofounderModal,
      level: 'member',
      handle: (i, a, ctx) =>
        submitCofounder(i as ModalSubmitInteraction, COFOUNDER_ROLES[Number(a[0])] ?? 'Technical', ctx),
    },
    { prefix: CID.amaAsk, level: 'member', handle: (i, a) => amaAsk(i as ButtonInteraction, a) },
    {
      prefix: CID.amaModal,
      level: 'member',
      handle: (i, a, ctx) => amaSubmit(i as ModalSubmitInteraction, a, ctx),
    },
    {
      prefix: CID.feedbackModal,
      level: 'member',
      handle: (i, _a, ctx) => submitFeedback(i as ModalSubmitInteraction, ctx),
    },
  ],
};
