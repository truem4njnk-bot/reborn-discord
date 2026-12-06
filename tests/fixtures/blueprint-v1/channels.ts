import type { CategorySpec, ChannelSpec, OverwriteSpec, Perm } from '../../../src/config/blueprint/types.js';

const STAFF_VIEW: OverwriteSpec[] = [
  { target: 'role:founder', allow: ['ViewChannel'] },
  { target: 'role:team', allow: ['ViewChannel'] },
  { target: 'role:admin', allow: ['ViewChannel'] },
  { target: 'role:moderator', allow: ['ViewChannel'] },
  { target: 'role:community_manager', allow: ['ViewChannel'] },
];

const STAFF_POST: Perm[] = ['ViewChannel', 'SendMessages', 'CreatePublicThreads', 'SendMessagesInThreads'];

/** The bot's managed role must be listed explicitly wherever @everyone is denied, otherwise the bot is locked out too. */
const BOT_ACCESS: OverwriteSpec = {
  target: 'role:bot',
  allow: [
    'ViewChannel',
    'SendMessages',
    'SendMessagesInThreads',
    'EmbedLinks',
    'AttachFiles',
    'ReadMessageHistory',
    'ManageMessages',
    'PinMessages',
    'ManageThreads',
    'CreatePrivateThreads',
    'CreatePublicThreads',
  ],
};

const READ_ONLY_FOR_INTEGRATIONS: OverwriteSpec[] = [
  { target: 'role:int_wick', allow: ['ViewChannel', 'ReadMessageHistory'] },
  { target: 'role:int_statbot', allow: ['ViewChannel', 'ReadMessageHistory'] },
];

/** Members who passed verification. */
const GATED: OverwriteSpec[] = [
  { target: '@everyone', deny: ['ViewChannel'] },
  { target: 'role:verified', allow: ['ViewChannel'] },
  ...STAFF_VIEW,
  BOT_ACCESS,
  ...READ_ONLY_FOR_INTEGRATIONS,
];

/** Readable by verified members, posting reserved to staff. */
const READ_ONLY_DENY: Perm[] = [
  'SendMessages',
  'CreatePublicThreads',
  'CreatePrivateThreads',
  'SendMessagesInThreads',
];

const STAFF_ONLY: OverwriteSpec[] = [
  { target: '@everyone', deny: ['ViewChannel'] },
  ...STAFF_VIEW,
  BOT_ACCESS,
];

const SYSTEMS_ONLY: OverwriteSpec[] = [
  { target: '@everyone', deny: ['ViewChannel'] },
  { target: 'role:founder', allow: ['ViewChannel'] },
  { target: 'role:admin', allow: ['ViewChannel'] },
  { target: 'role:moderator', allow: ['ViewChannel'] },
  BOT_ACCESS,
];

const staffCanPost: OverwriteSpec[] = [
  { target: 'role:founder', allow: STAFF_POST },
  { target: 'role:admin', allow: STAFF_POST },
  { target: 'role:community_manager', allow: STAFF_POST },
  { target: 'role:team', allow: STAFF_POST },
];

const readOnly: OverwriteSpec[] = [
  { target: '@everyone', deny: READ_ONLY_DENY },
  { target: 'role:verified', deny: READ_ONLY_DENY },
  ...staffCanPost,
  BOT_ACCESS,
];

/** Forums where new posts are created via bot commands (structured, validated submissions). Replies stay open. */
const botOnlyPosts: OverwriteSpec[] = [
  { target: '@everyone', deny: ['SendMessages'] },
  { target: 'role:verified', deny: ['SendMessages'], allow: ['SendMessagesInThreads'] },
  ...staffCanPost,
  BOT_ACCESS,
];

export const CATEGORIES: CategorySpec[] = [
  {
    key: 'cat_start',
    name: 'START HERE',
    stage: 'prelaunch',
    overwrites: [
      { target: '@everyone', allow: ['ViewChannel', 'ReadMessageHistory'], deny: READ_ONLY_DENY },
      { target: 'role:verified', deny: READ_ONLY_DENY },
      ...staffCanPost,
      BOT_ACCESS,
    ],
  },
  { key: 'cat_reborn', name: 'REBORN', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_community', name: 'COMMUNITY', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_builders', name: 'BUILDERS HUB', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_marketplace', name: 'MARKETPLACE', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_support', name: 'SUPPORT', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_events', name: 'EVENTS & VOICE', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_team', name: 'TEAM — PRIVATE', stage: 'prelaunch', overwrites: STAFF_ONLY },
  { key: 'cat_systems', name: 'SYSTEMS — PRIVATE', stage: 'prelaunch', overwrites: SYSTEMS_ONLY },
];

export const CHANNELS: ChannelSpec[] = [
  // START HERE — visible before verification.
  {
    key: 'welcome',
    name: 'welcome',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Welcome to REBORN. Every project deserves a second life.',
  },
  {
    key: 'rules',
    name: 'rules',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Read and accept the rules to unlock the community.',
  },
  {
    key: 'announcements',
    name: 'announcements',
    kind: 'announcement',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Official REBORN announcements. Follow this channel to get updates in your own server.',
  },
  {
    key: 'getting_started',
    name: 'getting-started',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'How this server works and where to begin.',
    overwrites: [
      { target: '@everyone', deny: ['ViewChannel'] },
      { target: 'role:verified', allow: ['ViewChannel'] },
      ...STAFF_VIEW,
    ],
  },
  {
    key: 'choose_roles',
    name: 'choose-roles',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Pick your interests and notifications. You can change them any time.',
    overwrites: [
      { target: '@everyone', deny: ['ViewChannel'] },
      { target: 'role:verified', allow: ['ViewChannel'] },
      ...STAFF_VIEW,
    ],
  },

  // REBORN
  {
    key: 'about',
    name: 'about-reborn',
    kind: 'text',
    category: 'cat_reborn',
    stage: 'prelaunch',
    topic: 'What REBORN is, who it is for, and how it works.',
    overwrites: readOnly,
  },
  {
    key: 'roadmap',
    name: 'roadmap',
    kind: 'text',
    category: 'cat_reborn',
    stage: 'prelaunch',
    topic: 'Where REBORN is heading. Updated by the team.',
    overwrites: readOnly,
  },
  {
    key: 'dev_updates',
    name: 'development-updates',
    kind: 'announcement',
    category: 'cat_reborn',
    stage: 'prelaunch',
    topic: 'Build log from the REBORN team: shipped features, fixes and progress.',
    overwrites: readOnly,
  },
  {
    key: 'feature_requests',
    name: 'feature-requests',
    kind: 'forum',
    category: 'cat_reborn',
    stage: 'prelaunch',
    topic:
      'Propose features with /suggest. One idea per post. Vote with the buttons, discuss in replies. Status tags are set by the team.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 1,
      sort: 0,
      tags: [
        { name: 'Marketplace' },
        { name: 'Listings' },
        { name: 'Trust & Safety' },
        { name: 'UX' },
        { name: 'Integrations' },
        { name: 'Under Review', moderated: true },
        { name: 'Planned', moderated: true },
        { name: 'Shipped', moderated: true },
        { name: 'Declined', moderated: true },
      ],
    },
  },
  {
    key: 'feedback',
    name: 'feedback',
    kind: 'forum',
    category: 'cat_reborn',
    stage: 'prelaunch',
    topic:
      'Share feedback on REBORN: what works, what does not, what is missing. Prefer private feedback? Use /feedback.',
    forum: {
      layout: 1,
      sort: 0,
      tags: [{ name: 'Product' }, { name: 'Website' }, { name: 'Community' }, { name: 'Bug' }],
    },
  },
  {
    key: 'ama_sessions',
    name: 'ama-sessions',
    kind: 'forum',
    category: 'cat_reborn',
    stage: 'scale',
    topic: 'Archive of AMA sessions. Each session has its own post with questions and answers.',
    overwrites: botOnlyPosts,
    forum: { botOnlyPosts: true, layout: 1, sort: 1, tags: [{ name: 'Upcoming' }, { name: 'Archived' }] },
  },

  // COMMUNITY
  {
    key: 'general',
    name: 'general',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Main conversation. Keep it friendly, keep it useful.',
  },
  {
    key: 'introductions',
    name: 'introductions',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Who you are, what you build, what you are looking for. One introduction per member.',
    slowmode: 21600,
  },
  {
    key: 'web3_talk',
    name: 'web3-talk',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Protocols, infrastructure, market structure. No shilling, no price calls.',
    slowmode: 5,
  },
  {
    key: 'off_topic',
    name: 'off-topic',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Everything else. Rules still apply.',
  },
  {
    key: 'bump',
    name: 'bump',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic:
      'Help REBORN grow: run /bump (DISBOARD) when it is available. Opt in to reminders in #choose-roles. Commands only.',
    overwrites: [
      // Members need Send Messages to open the command box; REBORN Bot removes plain chat messages here.
      { target: 'role:verified', deny: ['CreatePublicThreads', 'SendMessagesInThreads', 'AttachFiles'] },
      {
        target: 'role:int_disboard',
        allow: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'],
      },
    ],
  },

  // BUILDERS HUB
  {
    key: 'build_in_public',
    name: 'build-in-public',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic: 'One thread per project. Post progress, metrics, launches and lessons. Ask for feedback openly.',
    forum: {
      layout: 1,
      sort: 0,
      tags: [{ name: 'Progress' }, { name: 'Milestone' }, { name: 'Launch' }, { name: 'Feedback Wanted' }],
    },
  },
  {
    key: 'showcase',
    name: 'project-showcase',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic: 'Show what you built with /showcase. Constructive feedback only. Not a marketplace listing.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 2,
      sort: 1,
      tags: [
        { name: 'SaaS' },
        { name: 'Web3' },
        { name: 'AI' },
        { name: 'Mobile' },
        { name: 'Dev Tools' },
        { name: 'Community' },
        { name: 'Other' },
      ],
    },
  },
  {
    key: 'find_cofounder',
    name: 'find-a-cofounder',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic:
      'Find partners with /cofounder. State what you bring and what you need. Move to DMs only by mutual consent.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 1,
      sort: 1,
      tags: [
        { name: 'Technical' },
        { name: 'Business' },
        { name: 'Design' },
        { name: 'Growth' },
        { name: 'Filled', moderated: true },
      ],
    },
  },
  {
    key: 'developer_talk',
    name: 'developer-talk',
    kind: 'text',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic: 'Engineering talk: stacks, smart contracts, infra, code review.',
  },
  {
    key: 'services_hiring',
    name: 'services-and-hiring',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'scale',
    topic: 'Offer services or hire builders. No upfront payment requests in public threads.',
    forum: { layout: 1, sort: 1, tags: [{ name: 'Hiring' }, { name: 'For Hire' }, { name: 'Audit' }] },
  },

  // MARKETPLACE
  {
    key: 'marketplace_discussion',
    name: 'marketplace-discussion',
    kind: 'text',
    category: 'cat_marketplace',
    stage: 'prelaunch',
    topic:
      'Talk acquisitions, valuations and handovers. Community posts are not verified REBORN offers. Never send funds via DM.',
    slowmode: 10,
  },
  {
    key: 'project_revival',
    name: 'project-revival',
    kind: 'forum',
    category: 'cat_marketplace',
    stage: 'prelaunch',
    topic: 'Abandoned or stalled projects looking for a second life. Submit with /listing revive.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 1,
      sort: 1,
      tags: [
        { name: 'SaaS' },
        { name: 'Web3' },
        { name: 'Mobile' },
        { name: 'Community' },
        { name: 'Content' },
        { name: 'Other' },
        { name: 'Revived', moderated: true },
      ],
    },
  },
  {
    key: 'sell_project',
    name: 'sell-a-project',
    kind: 'forum',
    category: 'cat_marketplace',
    stage: 'launch',
    topic:
      'Community listings created with /listing sell. Not verified by REBORN. Never pay outside an agreed, verifiable process.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 1,
      sort: 1,
      tags: [
        { name: 'SaaS' },
        { name: 'Web3' },
        { name: 'Mobile' },
        { name: 'Community' },
        { name: 'Content' },
        { name: 'Other' },
        { name: 'Sold', moderated: true },
      ],
    },
  },
  {
    key: 'looking_to_buy',
    name: 'looking-to-buy',
    kind: 'forum',
    category: 'cat_marketplace',
    stage: 'launch',
    topic: 'Buyer requests created with /listing buy. Describe what you want to acquire and your criteria.',
    overwrites: botOnlyPosts,
    forum: {
      botOnlyPosts: true,
      layout: 1,
      sort: 1,
      tags: [
        { name: 'SaaS' },
        { name: 'Web3' },
        { name: 'Mobile' },
        { name: 'Community' },
        { name: 'Content' },
        { name: 'Other' },
        { name: 'Closed', moderated: true },
      ],
    },
  },
  {
    key: 'success_stories',
    name: 'success-stories',
    kind: 'forum',
    category: 'cat_marketplace',
    stage: 'scale',
    topic: 'Projects that found a second life. Curated by the team.',
    overwrites: botOnlyPosts,
    forum: { botOnlyPosts: true, layout: 2, sort: 1, tags: [{ name: 'Acquired' }, { name: 'Revived' }] },
  },

  // SUPPORT
  {
    key: 'faq',
    name: 'faq',
    kind: 'text',
    category: 'cat_support',
    stage: 'prelaunch',
    topic: 'Answers to common questions.',
    overwrites: readOnly,
  },
  {
    key: 'support_tickets',
    name: 'support-tickets',
    kind: 'text',
    category: 'cat_support',
    stage: 'prelaunch',
    topic: 'Open a private ticket with the team. Tickets are private threads only you and staff can see.',
    overwrites: readOnly,
  },
  {
    key: 'report_scam',
    name: 'report-a-scam',
    kind: 'text',
    category: 'cat_support',
    stage: 'prelaunch',
    topic: 'Report scams, impersonation and phishing privately. Reports are only visible to moderators.',
    overwrites: readOnly,
  },

  // EVENTS & VOICE
  {
    key: 'events',
    name: 'events',
    kind: 'text',
    category: 'cat_events',
    stage: 'prelaunch',
    topic: 'AMAs, Spaces, office hours and community events. Opt in to Event Alerts in #choose-roles.',
    overwrites: readOnly,
  },
  {
    key: 'voice_lounge',
    name: 'Lounge',
    kind: 'voice',
    category: 'cat_events',
    stage: 'prelaunch',
    userLimit: 25,
  },
  {
    key: 'voice_builders',
    name: 'Builders Room',
    kind: 'voice',
    category: 'cat_events',
    stage: 'prelaunch',
    userLimit: 10,
  },
  {
    key: 'voice_cowork',
    name: 'Coworking',
    kind: 'voice',
    category: 'cat_events',
    stage: 'launch',
    userLimit: 15,
  },
  { key: 'stage_townhall', name: 'Town Hall', kind: 'stage', category: 'cat_events', stage: 'scale' },

  // TEAM — PRIVATE
  {
    key: 'team_chat',
    name: 'team-chat',
    kind: 'text',
    category: 'cat_team',
    stage: 'prelaunch',
    topic: 'Internal team discussion.',
  },
  {
    key: 'mod_queue',
    name: 'mod-queue',
    kind: 'text',
    category: 'cat_team',
    stage: 'prelaunch',
    topic: 'Reports, new tickets and items waiting for a moderator decision.',
  },
  {
    key: 'growth_reports',
    name: 'growth-reports',
    kind: 'text',
    category: 'cat_team',
    stage: 'prelaunch',
    topic: 'Weekly growth, retention, invite source and DISBOARD reports.',
  },
  {
    key: 'private_feedback',
    name: 'private-feedback',
    kind: 'text',
    category: 'cat_team',
    stage: 'prelaunch',
    topic: 'Private feedback submitted with /feedback.',
  },
  { key: 'voice_team', name: 'Team Room', kind: 'voice', category: 'cat_team', stage: 'prelaunch' },

  // SYSTEMS — PRIVATE
  {
    key: 'mod_log',
    name: 'mod-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Moderation actions: warnings, timeouts, deletions, false-positive reviews.',
  },
  {
    key: 'member_log',
    name: 'member-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Joins, leaves, verifications, invite attribution.',
  },
  {
    key: 'ticket_log',
    name: 'ticket-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Ticket notifications and transcripts.',
  },
  {
    key: 'automod_log',
    name: 'automod-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Native Discord AutoMod alerts and Discord safety alerts.',
  },
  {
    key: 'wick_log',
    name: 'wick-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Wick security logs (anti-nuke, anti-raid). Configure Wick to log here.',
    overwrites: [
      {
        target: 'role:int_wick',
        allow: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory'],
      },
    ],
  },
  {
    key: 'bot_status',
    name: 'bot-status',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Availability of REBORN Bot and integrated third-party bots.',
  },
  {
    key: 'bot_log',
    name: 'bot-log',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'REBORN Bot operational events, configuration changes and builder runs.',
  },
  {
    key: 'community_updates',
    name: 'community-updates',
    kind: 'text',
    category: 'cat_systems',
    stage: 'prelaunch',
    topic: 'Discord Community Server updates channel (required by Discord).',
  },
];

export function channelSpec(key: string): ChannelSpec {
  const spec = CHANNELS.find((c) => c.key === key);
  if (!spec) throw new Error(`Unknown channel key: ${key}`);
  return spec;
}
