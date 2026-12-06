import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type RepliableInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { RULES } from '../../config/blueprint/content.js';
import { INTEREST_ROLE_KEYS, NOTIFICATION_ROLE_KEYS, roleSpec } from '../../config/blueprint/roles.js';
import { CID } from '../../config/customIds.js';
import { currentStage } from '../../builder/service.js';
import type { BotContext } from '../core/context.js';
import { brandEmbed, logEmbed } from '../core/embeds.js';
import {
  bumpDaily,
  channelId,
  fetchMember,
  hasRoleKey,
  recordEvent,
  roleId,
  upsertMember,
} from '../core/helpers.js';
import type { BotModule } from '../core/registry.js';
import { replyEphemeral, UserError } from '../core/router.js';
import { daysBetween, discordTimestamp } from '../lib/time.js';

async function member(i: RepliableInteraction): Promise<GuildMember> {
  const m = await fetchMember(i.guild!, i.user.id);
  if (!m) throw new UserError('Could not load your membership. Please try again.');
  return m;
}

function interestSelect(selected: string[], customId: string) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder('Select what describes you (optional)')
      .setMinValues(0)
      .setMaxValues(INTEREST_ROLE_KEYS.length)
      .addOptions(
        INTEREST_ROLE_KEYS.map((k) => ({
          label: roleSpec(k).name,
          value: k,
          description: roleSpec(k).description.slice(0, 100),
          default: selected.includes(k),
        })),
      ),
  );
}

/** Applies exactly the selected interest roles (adds missing, removes deselected). Never touches other roles. */
export async function applyInterests(ctx: BotContext, m: GuildMember, selected: string[]): Promise<string[]> {
  const valid = selected.filter((k) => INTEREST_ROLE_KEYS.includes(k));
  const add: string[] = [];
  const remove: string[] = [];
  for (const key of INTEREST_ROLE_KEYS) {
    const id = roleId(ctx, key);
    if (!id) continue;
    const has = m.roles.cache.has(id);
    if (valid.includes(key) && !has) add.push(id);
    if (!valid.includes(key) && has) remove.push(id);
  }
  try {
    if (add.length) await m.roles.add(add, 'Interest selection');
    if (remove.length) await m.roles.remove(remove, 'Interest selection');
  } catch (err) {
    ctx.logger.error({ err }, 'failed to update interest roles');
    throw new UserError('I could not update your roles. Please contact a moderator.');
  }
  return valid;
}

export function recommendations(ctx: BotContext, interests: string[]): string[] {
  const c = (k: string) => (channelId(ctx, k) ? `<#${channelId(ctx, k)}>` : null);
  const recs: (string | null)[] = [];
  recs.push(c('introductions') && `Say hello in ${c('introductions')}`);
  if (interests.includes('founder_builder'))
    recs.push(
      c('build_in_public') && `Start a build log in ${c('build_in_public')} and show work with /showcase`,
    );
  if (interests.includes('developer'))
    recs.push(c('developer_talk') && `Talk engineering in ${c('developer_talk')}`);
  if (interests.includes('founder_builder') || interests.includes('developer'))
    recs.push(c('find_cofounder') && `Looking for a partner? ${c('find_cofounder')} with /cofounder`);
  if (interests.includes('buyer') || interests.includes('seller'))
    recs.push(c('marketplace_discussion') && `Acquisitions and handovers: ${c('marketplace_discussion')}`);
  if (interests.includes('seller'))
    recs.push(c('project_revival') && `Stalled project? Propose a revival in ${c('project_revival')}`);
  recs.push(c('feature_requests') && `Shape REBORN: ${c('feature_requests')} with /suggest`);
  recs.push(c('choose_roles') && `Opt in to Event Alerts or Bump Reminder in ${c('choose_roles')}`);
  return recs.filter((r): r is string => Boolean(r));
}

async function start(i: RepliableInteraction, ctx: BotContext) {
  const m = await member(i);
  if (hasRoleKey(ctx, m, 'verified')) {
    const selected = INTEREST_ROLE_KEYS.filter((k) => hasRoleKey(ctx, m, k));
    await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [brandEmbed('You are already verified', 'Update your interests below or finish.')],
      components: [
        interestSelect(selected, CID.onboardingInterests),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(CID.onboardingFinish)
            .setLabel('Done')
            .setStyle(ButtonStyle.Primary),
        ),
      ],
    });
    return;
  }
  const rules = channelId(ctx, 'rules');
  await i.reply({
    flags: MessageFlags.Ephemeral,
    embeds: [
      brandEmbed(
        'Step 1 of 2 · Accept the rules',
        [
          `Please confirm you have read the rules${rules ? ` in <#${rules}>` : ''}. In short:`,
          '',
          ...RULES.map((r, n) => `${n + 1}. ${r.title}`),
          '',
          'REBORN will never ask for seed phrases, private keys, wallet connections or payments.',
        ].join('\n'),
      ),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(CID.onboardingAccept)
          .setLabel('I accept the rules')
          .setStyle(ButtonStyle.Primary),
      ),
    ],
  });
}

async function accept(i: ButtonInteraction, ctx: BotContext) {
  const m = await member(i);
  const cfg = ctx.config.get(i.guildId!);
  if (!hasRoleKey(ctx, m, 'verified')) {
    if (cfg.verification.raidLockdown) {
      await i.update({
        embeds: [
          brandEmbed(
            'Verification paused',
            'Verification is temporarily paused while the team handles unusual activity. Please try again later.',
          ),
        ],
        components: [],
      });
      return;
    }
    const ageDays = daysBetween(i.user.createdTimestamp, Date.now());
    if (ageDays < cfg.verification.minAccountAgeDays) {
      const eligible = i.user.createdTimestamp + cfg.verification.minAccountAgeDays * 86_400_000;
      await i.update({
        embeds: [
          brandEmbed(
            'Account too new',
            `To protect the community from throwaway accounts, Discord accounts must be at least ${cfg.verification.minAccountAgeDays} day(s) old. You can verify ${discordTimestamp(eligible, 'R')}.`,
          ),
        ],
        components: [],
      });
      await ctx.logs.send(
        'member_log',
        logEmbed('Verification deferred', [
          ['Member', `<@${m.id}> (${m.id})`],
          ['Account age', `${ageDays} day(s)`],
        ]),
      );
      return;
    }
    const verified = roleId(ctx, 'verified');
    if (!verified) throw new UserError('Verification is not set up yet. Please contact the team.');
    try {
      await m.roles.add(verified, 'Rules accepted and verified');
    } catch (err) {
      ctx.logger.error({ err }, 'failed to add verified role');
      throw new UserError('I could not verify you. Please contact a moderator.');
    }
    const now = Date.now();
    upsertMember(ctx.db, i.guildId!, m.id, { verified_at: now, rules_accepted_at: now });
    recordEvent(ctx.db, i.guildId!, m.id, 'verify');
    bumpDaily(ctx.db, i.guildId!, 'verifications');
    await maybeGrantEarlySupporter(ctx, m);
    await ctx.logs.send(
      'member_log',
      logEmbed('Member verified', [
        ['Member', `<@${m.id}> (${m.id})`],
        ['Account age', `${ageDays} day(s)`],
      ]),
    );
  }
  const selected = INTEREST_ROLE_KEYS.filter((k) => hasRoleKey(ctx, m, k));
  await i.update({
    embeds: [
      brandEmbed(
        'Step 2 of 2 · Personalize',
        'You now have access to the community. What describes you? This helps people find you; it grants no permissions.',
      ),
    ],
    components: [
      interestSelect(selected, CID.onboardingInterests),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(CID.onboardingFinish)
          .setLabel('Finish')
          .setStyle(ButtonStyle.Primary),
      ),
    ],
  });
}

async function maybeGrantEarlySupporter(ctx: BotContext, m: GuildMember) {
  const cfg = ctx.config.get(m.guild.id);
  if (!cfg.earlySupporter.autoGrant || currentStage(ctx.db, m.guild.id) !== 'prelaunch') return;
  const n = (
    ctx.db
      .prepare('SELECT COUNT(*) AS n FROM members WHERE guild_id = ? AND verified_at IS NOT NULL')
      .get(m.guild.id) as {
      n: number;
    }
  ).n;
  if (n > cfg.earlySupporter.firstVerifiedMembers) return;
  const id = roleId(ctx, 'early_supporter');
  if (!id || m.roles.cache.has(id)) return;
  await m.roles
    .add(id, `Early Supporter: verified member #${n} during pre-launch`)
    .catch((err) => ctx.logger.warn({ err }, 'could not grant early supporter'));
  recordEvent(ctx.db, m.guild.id, m.id, 'early_supporter', { auto: true, n });
}

async function interests(i: StringSelectMenuInteraction, ctx: BotContext, ephemeralReply: boolean) {
  const m = await member(i);
  if (!hasRoleKey(ctx, m, 'verified'))
    throw new UserError('Please verify first (press Verify in the welcome channel).');
  const applied = await applyInterests(ctx, m, i.values);
  const label = applied.length ? applied.map((k) => roleSpec(k).name).join(', ') : 'none';
  if (ephemeralReply) {
    await replyEphemeral(i, `Interests updated: ${label}.`);
    return;
  }
  await i.update({
    embeds: [brandEmbed('Step 2 of 2 · Personalize', `Selected: **${label}**. Press Finish when ready.`)],
    components: [
      interestSelect(applied, CID.onboardingInterests),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(CID.onboardingFinish)
          .setLabel('Finish')
          .setStyle(ButtonStyle.Primary),
      ),
    ],
  });
}

async function finish(i: ButtonInteraction, ctx: BotContext) {
  const m = await member(i);
  if (!hasRoleKey(ctx, m, 'verified')) throw new UserError('Please verify first.');
  const selected = INTEREST_ROLE_KEYS.filter((k) => hasRoleKey(ctx, m, k));
  upsertMember(ctx.db, i.guildId!, m.id, { onboarding_done_at: Date.now() });
  await i.update({
    embeds: [
      brandEmbed(
        'Welcome to REBORN',
        ['Suggested next steps for you:', '', ...recommendations(ctx, selected).map((r) => `- ${r}`)].join(
          '\n',
        ),
      ),
    ],
    components: [],
  });
}

async function toggleNotification(i: ButtonInteraction, args: string[], ctx: BotContext) {
  const key = args[0] ?? '';
  // Only opt-in notification roles can be toggled: the key is validated against the blueprint, never trusted as-is.
  if (!NOTIFICATION_ROLE_KEYS.includes(key)) throw new UserError('Unknown role.');
  const m = await member(i);
  if (!hasRoleKey(ctx, m, 'verified')) throw new UserError('Please verify first.');
  const id = roleId(ctx, key);
  if (!id) throw new UserError('This role is not set up yet.');
  const has = m.roles.cache.has(id);
  try {
    if (has) await m.roles.remove(id, 'Notification opt-out');
    else await m.roles.add(id, 'Notification opt-in');
  } catch (err) {
    ctx.logger.error({ err }, 'toggle notification role failed');
    throw new UserError('I could not update your roles. Please contact a moderator.');
  }
  await replyEphemeral(
    i,
    has
      ? `${roleSpec(key).name} removed. You will no longer be pinged.`
      : `${roleSpec(key).name} added. You can remove it any time with the same button.`,
  );
}

export const onboardingModule: BotModule = {
  name: 'onboarding',
  commands: [
    {
      name: 'verify',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('verify')
        .setDescription('Accept the rules and get access to the REBORN community')
        .setDMPermission(false)
        .toJSON(),
      execute: (i: ChatInputCommandInteraction, ctx) => start(i, ctx),
    },
    {
      name: 'roles',
      level: 'member',
      data: new SlashCommandBuilder()
        .setName('roles')
        .setDescription('Choose your interest roles')
        .setDMPermission(false)
        .toJSON(),
      async execute(i, ctx) {
        const m = await member(i);
        if (!hasRoleKey(ctx, m, 'verified')) throw new UserError('Please verify first with /verify.');
        const selected = INTEREST_ROLE_KEYS.filter((k) => hasRoleKey(ctx, m, k));
        await i.reply({
          flags: MessageFlags.Ephemeral,
          embeds: [
            brandEmbed(
              'Your interests',
              'Interests grant no permissions. Notifications are toggled in #choose-roles.',
            ),
          ],
          components: [interestSelect(selected, CID.rolesInterests)],
        });
      },
    },
  ],
  components: [
    { prefix: CID.onboardingStart, level: 'member', handle: (i, _a, ctx) => start(i, ctx) },
    {
      prefix: CID.onboardingAccept,
      level: 'member',
      handle: (i, _a, ctx) => accept(i as ButtonInteraction, ctx),
    },
    {
      prefix: CID.onboardingInterests,
      level: 'member',
      handle: (i, _a, ctx) => interests(i as StringSelectMenuInteraction, ctx, false),
    },
    {
      prefix: CID.onboardingFinish,
      level: 'member',
      handle: (i, _a, ctx) => finish(i as ButtonInteraction, ctx),
    },
    {
      prefix: CID.rolesInterests,
      level: 'member',
      handle: (i, _a, ctx) => interests(i as StringSelectMenuInteraction, ctx, true),
    },
    {
      prefix: CID.rolesToggle,
      level: 'member',
      handle: (i, a, ctx) => toggleNotification(i as ButtonInteraction, a, ctx),
    },
  ],
};
