import { AUTOMOD_RULES } from './automod.js';
import { CATEGORIES, CHANNELS } from './channels.js';
import { MESSAGES } from './content.js';
import { EVERYONE_PERMS, ROLES } from './roles.js';
import type { Blueprint, Stage } from './types.js';
import { stageIndex } from './types.js';

export * from './types.js';

export const BLUEPRINT: Blueprint = {
  everyonePermissions: EVERYONE_PERMS,
  roles: ROLES,
  categories: CATEGORIES,
  channels: CHANNELS,
  automod: AUTOMOD_RULES,
  messages: MESSAGES,
  // Panels of the original layout that now live inside archived channels. Their messages are kept (history), no
  // longer managed, and never pruned. Their content moved into the welcome, choose-roles and support panels.
  retired: [
    'msg_about',
    'msg_roadmap',
    'msg_getting_started',
    'msg_faq',
    'msg_report',
    'msg_marketplace',
    'msg_events',
  ],
  guild: {
    verificationLevel: 2,
    explicitContentFilter: 2,
    defaultMessageNotifications: 1,
    description:
      'Official REBORN community. Crypto-native marketplace to buy, sell and revive digital projects. Every project deserves a second life.',
    preferredLocale: 'en-US',
    systemChannel: 'member_log',
    systemChannelFlags: 1 | 4 | 8,
    community: {
      enable: true,
      rulesChannel: 'rules',
      publicUpdatesChannel: 'community_updates',
      safetyAlertsChannel: 'automod_log',
    },
  },
};

/** Blueprint filtered to everything that should exist at the given stage. Later stages are additive only. */
export function blueprintForStage(stage: Stage, bp: Blueprint = BLUEPRINT): Blueprint {
  const max = stageIndex(stage);
  const active = <T extends { stage: Stage }>(items: T[]) => items.filter((i) => stageIndex(i.stage) <= max);
  const categories = active(bp.categories);
  const categoryKeys = new Set(categories.map((c) => c.key));
  const channels = active(bp.channels).filter((c) => categoryKeys.has(c.category));
  const channelKeys = new Set(channels.map((c) => c.key));
  return {
    ...bp,
    roles: active(bp.roles),
    categories,
    channels,
    messages: active(bp.messages).filter((m) => channelKeys.has(m.channel)),
  };
}

/** Lowercase-hyphenated text channel name, optionally prefixed with one emoji and the "・" separator. */
const TEXT_CHANNEL_NAME = /^(?:\p{Extended_Pictographic}\uFE0F?・)?[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Structural validation: every reference points at something that exists. Run in tests and before every plan. */
export function validateBlueprint(bp: Blueprint = BLUEPRINT): string[] {
  const errors: string[] = [];
  const roleKeys = new Set(bp.roles.map((r) => r.key));
  const catKeys = new Set(bp.categories.map((c) => c.key));
  const chanKeys = new Set(bp.channels.map((c) => c.key));
  const dup = (keys: string[], what: string) => {
    const seen = new Set<string>();
    for (const k of keys) {
      if (seen.has(k)) errors.push(`duplicate ${what} key ${k}`);
      seen.add(k);
    }
  };
  dup(
    bp.roles.map((r) => r.key),
    'role',
  );
  dup([...bp.categories.map((c) => c.key), ...bp.channels.map((c) => c.key)], 'channel/category');
  dup(
    bp.messages.map((m) => m.key),
    'message',
  );
  dup(
    bp.automod.map((a) => a.key),
    'automod',
  );
  const checkOverwrites = (owner: string, list: { target: string }[] | undefined) => {
    for (const o of list ?? []) {
      if (o.target === '@everyone') continue;
      const key = o.target.slice('role:'.length);
      if (!roleKeys.has(key)) errors.push(`${owner}: overwrite references unknown role ${key}`);
    }
  };
  for (const c of bp.categories) checkOverwrites(c.key, c.overwrites);
  for (const ch of bp.channels) {
    if (!catKeys.has(ch.category)) errors.push(`${ch.key}: unknown category ${ch.category}`);
    checkOverwrites(ch.key, ch.overwrites);
    if (ch.kind === 'forum' && !ch.forum) errors.push(`${ch.key}: forum channel without forum spec`);
    if (ch.forum && ch.forum.tags.length > 20) errors.push(`${ch.key}: forums allow at most 20 tags`);
    if (!TEXT_CHANNEL_NAME.test(ch.name) && ch.kind !== 'voice' && ch.kind !== 'stage')
      errors.push(
        `${ch.key}: text channel names must be lowercase-hyphenated, optionally prefixed with "<emoji>・"`,
      );
    if (ch.archived && bp.messages.some((m) => m.channel === ch.key))
      errors.push(`${ch.key}: archived channels cannot hold managed panels`);
    if (ch.topic && ch.topic.length > (ch.kind === 'forum' ? 4096 : 1024))
      errors.push(`${ch.key}: topic too long`);
    const cat = bp.categories.find((c) => c.key === ch.category);
    if (cat && stageIndex(cat.stage) > stageIndex(ch.stage))
      errors.push(`${ch.key}: channel stage earlier than category`);
  }
  for (const m of bp.messages)
    if (!chanKeys.has(m.channel)) errors.push(`${m.key}: unknown channel ${m.channel}`);
  const activeKeys = new Set([...catKeys, ...chanKeys]);
  const former = new Set<string>();
  for (const spec of [...bp.categories, ...bp.channels])
    for (const k of spec.formerKeys ?? []) {
      if (activeKeys.has(k)) errors.push(`${spec.key}: former key ${k} is still an active key`);
      if (former.has(k)) errors.push(`${spec.key}: former key ${k} is claimed twice`);
      former.add(k);
    }
  for (const k of bp.retired ?? [])
    if (activeKeys.has(k) || bp.messages.some((m) => m.key === k))
      errors.push(`retired key ${k} is still in use`);
  for (const a of bp.automod)
    for (const r of a.exemptRoles) if (!roleKeys.has(r)) errors.push(`${a.key}: unknown role ${r}`);
  for (const r of bp.roles) {
    if (r.selfAssignable && r.kind !== 'interest' && r.kind !== 'notification')
      errors.push(`${r.key}: only interest/notification roles may be self-assignable`);
    if ((r.kind === 'interest' || r.kind === 'notification') && r.permissions.length > 0)
      errors.push(`${r.key}: interest/notification roles must not carry permissions`);
  }
  const g = bp.guild;
  for (const k of [
    g.systemChannel,
    g.community.rulesChannel,
    g.community.publicUpdatesChannel,
    g.community.safetyAlertsChannel,
  ])
    if (!chanKeys.has(k)) errors.push(`guild settings reference unknown channel ${k}`);
  const counts = new Map<number, number>();
  for (const a of bp.automod) counts.set(a.triggerType, (counts.get(a.triggerType) ?? 0) + 1);
  if ((counts.get(1) ?? 0) > 6) errors.push('AutoMod allows at most 6 keyword rules');
  for (const t of [3, 4, 5, 6])
    if ((counts.get(t) ?? 0) > 1) errors.push(`AutoMod allows one rule of trigger type ${t}`);
  return errors;
}
