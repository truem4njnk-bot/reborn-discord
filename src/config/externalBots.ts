import type { Perm } from './blueprint/types.js';

/**
 * Registry of approved third-party bots. Responsibilities are split so systems never act on the same event twice:
 *
 * | Concern                         | Owner                         |
 * |---------------------------------|-------------------------------|
 * | Keyword / spam / mention blocks | Discord AutoMod (edge, native)|
 * | Phishing, links, invites, rate  | REBORN Bot                    |
 * | Warnings, timeouts, tickets     | REBORN Bot                    |
 * | Join-rate raid detection        | REBORN Bot (alert + lockdown) |
 * | Anti-nuke (mass deletes/bans)   | Wick                          |
 * | Analytics dashboards            | Statbot                       |
 * | Server listing / bumps          | DISBOARD (manual /bump only)  |
 *
 * Bot user IDs are public application IDs. They are configurable because they must be verified by the owner in the
 * OAuth2 consent screen (it shows the verified bot name) before trusting them.
 */
export interface ExternalBotSpec {
  key: 'disboard' | 'wick' | 'statbot';
  name: string;
  defaultUserId: string;
  roleKey: string;
  website: string;
  purpose: string;
  /** Minimum guild-level permissions to request in the OAuth2 URL. Never Administrator. */
  permissions: Perm[];
  freeTierNotes: string[];
  paidFeaturesToAvoid: string[];
  outagePlan: string[];
}

export const EXTERNAL_BOTS: ExternalBotSpec[] = [
  {
    key: 'disboard',
    name: 'DISBOARD',
    defaultUserId: '302050872383242240',
    roleKey: 'int_disboard',
    website: 'https://disboard.org',
    purpose: 'Public server listing. Members run /bump manually every 2 hours to move REBORN up the listing.',
    permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'CreateInstantInvite'],
    freeTierNotes: [
      'Listing, tags, description and /bump (2-hour cooldown) are free.',
      'DISBOARD needs to create an invite for the listing (Create Invite permission).',
    ],
    paidFeaturesToAvoid: ['DISBOARD Pro (accelerated bumps). Not required and not used.'],
    outagePlan: [
      'Bump reminders pause automatically when no new bump is detected; nothing breaks.',
      'Growth continues through X (@RebornMarketApp) and direct invites; invite tracking keeps working.',
      'If DISBOARD leaves the guild, REBORN Bot posts an alert in #bot-status.',
    ],
  },
  {
    key: 'wick',
    name: 'Wick',
    defaultUserId: '536991182035746816',
    roleKey: 'int_wick',
    website: 'https://wickbot.com',
    purpose: 'Second security layer: anti-nuke (mass channel/role deletion, mass bans, rogue admin actions).',
    permissions: [
      'ViewChannel',
      'ReadMessageHistory',
      'SendMessages',
      'EmbedLinks',
      'ViewAuditLog',
      'ManageRoles',
      'ManageChannels',
      'ManageWebhooks',
      'KickMembers',
      'BanMembers',
      'ModerateMembers',
      'ManageMessages',
    ],
    freeTierNotes: [
      'Core anti-nuke is available on the free tier; advanced thresholds and some modules are Premium.',
      'Wick documentation suggests Administrator. REBORN deliberately grants a scoped permission set instead; the owner may grant more manually after review.',
    ],
    paidFeaturesToAvoid: ['Wick Premium modules. Configure only free modules.'],
    outagePlan: [
      'REBORN Bot anti-raid and Discord AutoMod keep running independently.',
      'Owner keeps 2FA enabled and limits the number of Administrator holders.',
      'Use /config set raidLockdown true to pause verifications during an incident.',
    ],
  },
  {
    key: 'statbot',
    name: 'Statbot',
    defaultUserId: '491769129318088714',
    roleKey: 'int_statbot',
    website: 'https://statbot.net',
    purpose:
      'Analytics dashboard (messages, voice, members). REBORN Bot keeps its own privacy-light growth stats.',
    permissions: ['ViewChannel', 'ReadMessageHistory', 'SendMessages', 'EmbedLinks'],
    freeTierNotes: [
      'Core statistics and dashboard are free with limited history.',
      'Statbot API access requires Premium: REBORN does not use it.',
    ],
    paidFeaturesToAvoid: ['Statbot Premium (extended history, API, exports).'],
    outagePlan: [
      'REBORN Bot /stats and weekly #growth-reports continue to work from its own database.',
      'Statbot cannot backfill data from while it was offline; note gaps in reports.',
    ],
  },
];

export function externalBot(key: ExternalBotSpec['key']): ExternalBotSpec {
  const b = EXTERNAL_BOTS.find((x) => x.key === key);
  if (!b) throw new Error(`Unknown external bot ${key}`);
  return b;
}

/** DISBOARD's documented bump cooldown. */
export const DISBOARD_BUMP_COOLDOWN_MS = 2 * 60 * 60 * 1000;

export const DISBOARD_LISTING = {
  shortDescription:
    'Crypto-native marketplace to buy, sell and revive digital projects. Pre-launch community.',
  description: [
    'REBORN is a crypto-native marketplace for buying, selling, acquiring and reviving digital projects.',
    '',
    'Every project deserves a second life. This is the official community, built for Web3 founders, developers, indie hackers and buyers who believe good work should not die in a forgotten repo.',
    '',
    'What you will find here:',
    '- Build in public threads and project showcases',
    '- Find a cofounder and builder networking',
    '- Project revival discussions for stalled or abandoned projects',
    '- Early access to REBORN updates, roadmap and feedback sessions',
    '- AMAs and office hours with the team',
    '',
    'Safety first: we never ask for seed phrases, private keys or wallet connections. Private tickets, active moderation and scam reporting are built in.',
    '',
    'Buy. Sell. Revive.  |  X: @RebornMarketApp',
  ].join('\n'),
  /** Tag candidates in priority order; DISBOARD limits the number and length of tags, use the first ones that fit. */
  tags: ['web3', 'crypto', 'startup', 'marketplace', 'developers', 'indie-hackers', 'founders', 'saas'],
  language: 'English',
  category: 'Community',
} as const;
