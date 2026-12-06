import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type RepliableInteraction,
  type SlashCommandStringOption,
} from 'discord.js';
import { COMMUNITY_DISCLAIMER } from '../../config/brand.js';
import { CID } from '../../config/customIds.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed, sanitize } from '../core/embeds.js';
import { hasLevel, isStaffMember } from '../core/guards.js';
import { currentStage } from '../../builder/service.js';
import { stageIndex } from '../../config/blueprint/types.js';
import { channelId, fetchMember, hasRoleKey, optionalUrl, str } from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { recentSubmissions } from './engagement.js';
import { createForumPost, setStatusTag } from './forumPost.js';

export const LISTING_CATEGORIES = ['SaaS', 'Web3', 'Mobile', 'Community', 'Content', 'Other'] as const;

/** All listing types share one marketplace forum; the (moderated) type tag tells them apart. */
export const MARKETPLACE_CHANNEL = 'marketplace';

export const LISTING_TYPES = {
  sell: { label: 'Sell a project', typeTag: 'Selling', closedTag: 'Sold', opensAt: 'launch' },
  buy: { label: 'Looking to buy', typeTag: 'Buying', closedTag: 'Closed', opensAt: 'launch' },
  revive: {
    label: 'Project revival',
    typeTag: 'Project Revival',
    closedTag: 'Revived',
    opensAt: 'prelaunch',
  },
} as const;
export type ListingType = keyof typeof LISTING_TYPES;

const isListingType = (v: string): v is ListingType => Object.hasOwn(LISTING_TYPES, v);

/** Anti-scam gate for structured marketplace submissions. Returns a user-facing reason when blocked. */
export function submissionBlockReason(
  ctx: BotContext,
  member: GuildMember,
  type: ListingType,
  now = Date.now(),
): string | null {
  if (!channelId(ctx, MARKETPLACE_CHANNEL)) return 'The marketplace forum is not set up yet.';
  if (stageIndex(currentStage(ctx.db, member.guild.id)) < stageIndex(LISTING_TYPES[type].opensAt))
    return 'Selling and buying listings open at public launch. Until then, use /listing revive or a Discussion post in the marketplace forum.';
  if (isStaffMember(member)) return null;
  const cfg = ctx.config.get(member.guild.id).marketplace;
  if (!hasRoleKey(ctx, member, 'verified')) return 'Please verify first.';
  if (cfg.requireCommunityMember && !hasRoleKey(ctx, member, 'community_member'))
    return 'Structured submissions require the Community Member role, earned through genuine participation (see /rep view). This keeps throwaway scam accounts out.';
  const joined = member.joinedTimestamp ?? now;
  if (now - joined < cfg.minMembershipDays * 86_400_000)
    return `You need to be a member for at least ${cfg.minMembershipDays} day(s) before submitting.`;
  if (
    recentSubmissions(ctx, member.guild.id, member.id, `listing_${type}`, 86_400_000) >=
    cfg.dailySubmissionLimit
  )
    return `You can submit at most ${cfg.dailySubmissionLimit} ${LISTING_TYPES[type].label.toLowerCase()} post(s) per day.`;
  return null;
}

function input(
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

function listingModal(type: ListingType, categoryIndex: number): ModalBuilder {
  const m = new ModalBuilder()
    .setCustomId(`${CID.listingModal}:${type}:${categoryIndex}`)
    .setTitle(LISTING_TYPES[type].label);
  if (type === 'sell')
    return m.addComponents(
      input('title', 'Project name', TextInputStyle.Short, 2, 80),
      input(
        'description',
        'What it is and what is included',
        TextInputStyle.Paragraph,
        40,
        1000,
        true,
        'Code, domain, users, social accounts, documentation…',
      ),
      input('traction', 'Traction (users, revenue, activity)', TextInputStyle.Paragraph, 5, 500),
      input(
        'terms',
        'Why selling + expected terms',
        TextInputStyle.Paragraph,
        10,
        500,
        true,
        'e.g. no time to maintain; open to offers',
      ),
      input('url', 'Public link (https://, optional)', TextInputStyle.Short, 0, 200, false),
    );
  if (type === 'buy')
    return m.addComponents(
      input('title', 'What are you looking for?', TextInputStyle.Short, 5, 80),
      input('description', 'Criteria (type, size, stack, audience)', TextInputStyle.Paragraph, 30, 1000),
      input('traction', 'Budget range (optional)', TextInputStyle.Short, 0, 100, false),
      input('terms', 'Timeline and what you plan to do with it', TextInputStyle.Paragraph, 10, 500),
    );
  return m.addComponents(
    input('title', 'Project name', TextInputStyle.Short, 2, 80),
    input('description', 'What it is and why it stalled', TextInputStyle.Paragraph, 30, 1000),
    input('traction', 'What exists today (code, users, brand)', TextInputStyle.Paragraph, 10, 500),
    input('terms', 'What it needs to come back to life', TextInputStyle.Paragraph, 10, 500),
    input('url', 'Public link (https://, optional)', TextInputStyle.Short, 0, 200, false),
  );
}

async function gate(i: RepliableInteraction, type: ListingType, ctx: BotContext) {
  const member = await fetchMember(i.guild!, i.user.id);
  if (!member) throw new UserError('Could not load your membership.');
  const reason = submissionBlockReason(ctx, member, type);
  if (reason) throw new UserError(reason);
}

async function submit(i: ModalSubmitInteraction, type: ListingType, categoryIndex: number, ctx: BotContext) {
  await gate(i, type, ctx);
  const category = LISTING_CATEGORIES[categoryIndex] ?? 'Other';
  const title = str(i.fields.getTextInputValue('title'), 80, 'Title', 2);
  const description = str(i.fields.getTextInputValue('description'), 1000, 'Description', 30);
  const traction = i.fields.getTextInputValue('traction').trim().slice(0, 500);
  const terms = str(i.fields.getTextInputValue('terms'), 500, 'Details', 10);
  const url = i.fields.fields.has('url') ? optionalUrl(i.fields.getTextInputValue('url')) : null;
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  const res = ctx.db
    .prepare(
      "INSERT INTO submissions (guild_id, author_id, type, category, title, data_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)",
    )
    .run(
      i.guildId,
      i.user.id,
      `listing_${type}`,
      category,
      title,
      JSON.stringify({ description, traction, terms, url }),
      Date.now(),
    );
  const id = Number(res.lastInsertRowid);
  const labels =
    type === 'sell'
      ? ['Included', 'Traction', 'Reason & terms']
      : type === 'buy'
        ? ['Criteria', 'Budget', 'Timeline & plans']
        : ['Background', 'What exists', 'What it needs'];
  const embed = brandEmbed(`${title}`, `**${labels[0]}**\n${sanitize(description)}`)
    .addFields(
      { name: 'Type', value: LISTING_TYPES[type].label, inline: true },
      { name: 'Category', value: category, inline: true },
      { name: 'Posted by', value: `<@${i.user.id}>`, inline: true },
    )
    .addFields({ name: labels[1]!, value: sanitize(traction) || 'Not specified' })
    .addFields({ name: labels[2]!, value: sanitize(terms) });
  if (url) embed.addFields({ name: 'Link', value: url });
  embed.addFields({ name: 'Important', value: COMMUNITY_DISCLAIMER });
  embed.setFooter({ text: `Community submission #${id} · Not a verified REBORN offer` });
  const thread = await createForumPost(ctx, MARKETPLACE_CHANNEL, `${title}`, { embeds: [embed] }, [
    LISTING_TYPES[type].typeTag,
    category,
  ]);
  ctx.db.prepare('UPDATE submissions SET thread_id = ? WHERE id = ?').run(thread.id, id);
  await ctx.logs.send(
    'mod_log',
    logEmbed('Marketplace submission', [
      ['Type', LISTING_TYPES[type].label],
      ['Author', `<@${i.user.id}> (${i.user.id})`],
      ['Post', `<#${thread.id}>`],
    ]),
  );
  await i.editReply(`Posted as community submission #${id}: <#${thread.id}>`);
}

function categorySelect(type: ListingType) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${CID.listingCategory}:${type}`)
      .setPlaceholder('Select a category')
      .addOptions(LISTING_CATEGORIES.map((c, n) => ({ label: c, value: String(n) }))),
  );
}

async function listingCommand(i: ChatInputCommandInteraction, ctx: BotContext) {
  const sub = i.options.getSubcommand();
  if (sub === 'close') {
    const id = i.options.getInteger('id', true);
    const row = ctx.db
      .prepare("SELECT * FROM submissions WHERE id = ? AND guild_id = ? AND type LIKE 'listing_%'")
      .get(id, i.guildId) as
      { id: number; author_id: string; type: string; thread_id: string | null; status: string } | undefined;
    if (!row) throw new UserError('Submission not found.');
    if (row.author_id !== i.user.id && !hasLevel(i, 'moderator'))
      throw new UserError('Only the author or staff can close this post.');
    if (row.status !== 'open') throw new UserError('Already closed.');
    const type = row.type.replace('listing_', '') as ListingType;
    ctx.db.prepare("UPDATE submissions SET status = 'closed' WHERE id = ?").run(id);
    if (row.thread_id) {
      const thread = await ctx.client.channels.fetch(row.thread_id).catch(() => null);
      if (thread?.isThread()) {
        await setStatusTag(
          thread,
          LISTING_TYPES[type].closedTag,
          Object.values(LISTING_TYPES).map((t) => t.closedTag),
        ).catch(() => undefined);
        await thread.send({
          embeds: [
            brandEmbed(
              `Marked as ${LISTING_TYPES[type].closedTag.toLowerCase()}`,
              `Closed by <@${i.user.id}>.`,
            ),
          ],
        });
        await thread.setLocked(true).catch(() => undefined);
        await thread.setArchived(true).catch(() => undefined);
      }
    }
    await replyEphemeral(i, `Submission #${id} closed.`);
    return;
  }
  if (!isListingType(sub)) throw new UserError('Unknown listing type.');
  await gate(i, sub, ctx);
  const category = i.options.getString('category', true);
  const idx = LISTING_CATEGORIES.indexOf(category as (typeof LISTING_CATEGORIES)[number]);
  if (idx < 0) throw new UserError('Invalid category.');
  await i.showModal(listingModal(sub, idx));
}

const categoryOption = (o: SlashCommandStringOption) =>
  o
    .setName('category')
    .setDescription('Project category')
    .setRequired(true)
    .addChoices(...LISTING_CATEGORIES.map((c) => ({ name: c, value: c })));

export const marketplaceModule: BotModule = {
  name: 'marketplace',
  commands: [
    {
      name: 'listing',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('listing')
        .setDescription('Structured marketplace community submissions (not verified offers)')
        .setDMPermission(false)
        .addSubcommand((s) =>
          s
            .setName('sell')
            .setDescription('Post a project you want to sell or hand over')
            .addStringOption(categoryOption),
        )
        .addSubcommand((s) =>
          s
            .setName('buy')
            .setDescription('Post what kind of project you want to acquire')
            .addStringOption(categoryOption),
        )
        .addSubcommand((s) =>
          s
            .setName('revive')
            .setDescription('Propose a stalled project for revival')
            .addStringOption(categoryOption),
        )
        .addSubcommand((s) =>
          s
            .setName('close')
            .setDescription('Mark your submission as sold / closed / revived')
            .addIntegerOption((o) =>
              o
                .setName('id')
                .setDescription('Submission ID (shown in the post footer)')
                .setRequired(true)
                .setMinValue(1),
            ),
        )
        .toJSON(),
      execute: listingCommand,
    },
  ],
  components: [
    {
      prefix: CID.listingOpen,
      level: 'member',
      handle: async (i, a, ctx) => {
        const type = a[0] ?? '';
        if (!isListingType(type)) throw new UserError('Unknown listing type.');
        await gate(i, type, ctx);
        await i.reply({
          flags: MessageFlags.Ephemeral,
          content: `${LISTING_TYPES[type].label}: choose a category.`,
          components: [categorySelect(type)],
        });
      },
    },
    {
      prefix: CID.listingCategory,
      level: 'member',
      handle: async (i, a, ctx) => {
        if (!i.isStringSelectMenu()) return;
        const type = a[0] ?? '';
        if (!isListingType(type)) throw new UserError('Unknown listing type.');
        const idx = Number(i.values[0]);
        if (!Number.isInteger(idx) || idx < 0 || idx >= LISTING_CATEGORIES.length)
          throw new UserError('Invalid category.');
        await gate(i, type, ctx);
        await i.showModal(listingModal(type, idx));
      },
    },
    {
      prefix: CID.listingModal,
      level: 'member',
      handle: async (i, a, ctx) => {
        const type = a[0] ?? '';
        if (!isListingType(type)) throw new UserError('Unknown listing type.');
        await submit(i as ModalSubmitInteraction, type, Number(a[1]), ctx);
      },
    },
  ],
};
