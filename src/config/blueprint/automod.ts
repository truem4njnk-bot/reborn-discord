import type { AutoModSpec } from './types.js';

const STAFF = ['founder', 'team', 'admin', 'moderator', 'community_manager'];

/**
 * Native AutoMod is the first, edge-level filter (runs on Discord's side, before the message is visible).
 * Discord limits per guild: 6 keyword rules, 1 spam, 1 keyword preset, 1 mention spam, 1 member profile rule.
 * Regex: max 10 patterns per rule, 260 chars each. Keep REBORN Bot responsible for links/invites to avoid double actions.
 */
export const AUTOMOD_RULES: AutoModSpec[] = [
  {
    key: 'am_scam',
    name: 'REBORN · Wallet & support scams',
    triggerType: 1,
    eventType: 1,
    triggerMetadata: {
      keyword_filter: [
        'free nitro',
        'nitro giveaway',
        'steam gift for you',
        'dm me for support',
        'dm for support',
      ],
      regex_patterns: [
        '(send|share|enter|give|submit|type)\\s+(me\\s+)?(your\\s+)?(seed|recovery|secret|mnemonic)\\s+(phrase|words)',
        '(send|share|give)\\s+(me\\s+)?(your\\s+)?private\\s+key',
        '(validate|sync|rectify|restore|verify|unlock)\\s+(your\\s+)?wallet',
        'claim\\s+(your\\s+)?(free\\s+)?(airdrop|tokens|nft|reward)s?\\s+(now|here|at)',
        '(reborn|official)\\s+(support|help\\s*desk)\\s+(dm|ticket)\\s+me',
      ],
      allow_list: [
        'never share your seed phrase',
        'never send your seed phrase',
        'do not share your seed phrase',
      ],
    },
    actions: ['block', 'alert'],
    blockMessage:
      'Blocked: this looks like a wallet or support scam. REBORN never asks for seed phrases or keys.',
    exemptRoles: STAFF,
  },
  {
    key: 'am_preset',
    name: 'REBORN · Harmful language',
    triggerType: 4,
    eventType: 1,
    // 2 = sexual content, 3 = slurs. Profanity (1) is intentionally not blocked: adults, builder culture.
    triggerMetadata: { presets: [2, 3], allow_list: [] },
    actions: ['block', 'alert'],
    blockMessage: 'Blocked by REBORN content policy.',
    exemptRoles: [],
  },
  {
    key: 'am_spam',
    name: 'REBORN · Spam',
    triggerType: 3,
    eventType: 1,
    triggerMetadata: {},
    actions: ['block', 'alert'],
    exemptRoles: STAFF,
  },
  {
    key: 'am_mentions',
    name: 'REBORN · Mention spam',
    triggerType: 5,
    eventType: 1,
    triggerMetadata: { mention_total_limit: 5, mention_raid_protection_enabled: true },
    actions: ['block', 'alert', 'timeout'],
    timeoutSeconds: 600,
    blockMessage: 'Too many mentions in one message.',
    exemptRoles: STAFF,
  },
  {
    key: 'am_profile',
    name: 'REBORN · Staff impersonation in profiles',
    triggerType: 6,
    eventType: 2,
    triggerMetadata: {
      keyword_filter: ['reborn support', 'reborn admin', 'reborn team', 'reborn mod', 'reborn helpdesk'],
      regex_patterns: ['r[e3]b[o0]rn\\s*(support|admin|team|mod|staff)'],
    },
    actions: ['block_interaction'],
    exemptRoles: STAFF,
    optional: true,
  },
];
