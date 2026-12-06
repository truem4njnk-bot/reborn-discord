import type { CategorySpec, ChannelSpec, OverwriteSpec, Perm } from './types.js';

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

/** Forums where new posts are created via bot commands (structured, validated submissions). Replies stay open. */
const botOnlyPosts: OverwriteSpec[] = [
  { target: '@everyone', deny: ['SendMessages'] },
  { target: 'role:verified', deny: ['SendMessages'], allow: ['SendMessagesInThreads'] },
  ...staffCanPost,
  BOT_ACCESS,
];

/**
 * Hidden, read-only archive for channels retired by the Pre-Launch restructure. Staff can still read the history;
 * nobody can post. Archived channels are never created on a new server (see LifecycleSpec.archived).
 */
const ARCHIVE_ONLY: OverwriteSpec[] = [
  {
    target: '@everyone',
    deny: [
      'ViewChannel',
      'SendMessages',
      'SendMessagesInThreads',
      'CreatePublicThreads',
      'CreatePrivateThreads',
      'AddReactions',
      'Connect',
    ],
  },
  ...STAFF_VIEW.map((o) => ({ ...o, allow: ['ViewChannel', 'ReadMessageHistory'] as Perm[] })),
  // Discord only accepts an overwrite bit from a bot that holds that bit in the parent category. @everyone is denied
  // AddReactions and Connect here, so the bot role must keep them in the archive, otherwise every channel moved into
  // the archive is rejected with 50013 "Missing Permissions" (production incident, Pre-Launch migration).
  { ...BOT_ACCESS, allow: [...BOT_ACCESS.allow!, 'AddReactions', 'Connect'] },
];

/** Forums where members open posts themselves; a tag is required so one forum can replace several channels. */
const memberPosts: OverwriteSpec[] = [
  { target: 'role:verified', allow: ['SendMessages', 'SendMessagesInThreads'] },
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
  { key: 'cat_community', name: 'COMMUNITY', stage: 'prelaunch', overwrites: GATED },
  {
    key: 'cat_builders',
    name: 'BUILDERS & MARKETPLACE',
    stage: 'prelaunch',
    overwrites: GATED,
  },
  { key: 'cat_support', name: 'SUPPORT', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_voice', formerKeys: ['cat_events'], name: 'VOICE', stage: 'prelaunch', overwrites: GATED },
  { key: 'cat_team', name: 'TEAM — PRIVATE', stage: 'prelaunch', overwrites: STAFF_ONLY },
  { key: 'cat_systems', name: 'SYSTEMS — PRIVATE', stage: 'prelaunch', overwrites: SYSTEMS_ONLY },
  // Reuses the former REBORN category, so no category is created or deleted during the migration.
  {
    key: 'cat_archive',
    formerKeys: ['cat_reborn'],
    name: 'ARCHIVE',
    stage: 'prelaunch',
    overwrites: ARCHIVE_ONLY,
  },
  // The former MARKETPLACE category is empty after the restructure. Hidden, never created; the owner may delete it.
  {
    key: 'cat_marketplace',
    name: 'LEGACY — EMPTY',
    stage: 'prelaunch',
    archived: true,
    overwrites: ARCHIVE_ONLY,
  },
];

const ARCHIVED_TOPIC = (previous: string) =>
  `Archived during the Pre-Launch restructure. Read-only, staff only. Previously: ${previous}`.slice(0, 1024);

/** A retired channel: same key and type as before, moved to the hidden archive, permissions fully replaced. */
function archived(spec: Omit<ChannelSpec, 'category' | 'stage' | 'archived'>): ChannelSpec {
  return {
    ...spec,
    category: 'cat_archive',
    stage: 'prelaunch',
    archived: true,
    overwrites: undefined,
    slowmode: undefined,
    ...(spec.topic !== undefined ? { topic: ARCHIVED_TOPIC(spec.topic) } : {}),
  };
}

export const CHANNELS: ChannelSpec[] = [
  // START HERE — welcome, rules and announcements are readable before verification.
  {
    key: 'welcome',
    name: '👋・welcome',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Welcome to REBORN. Every project deserves a second life. About, roadmap and verification.',
  },
  {
    key: 'rules',
    name: '📜・rules',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Read and accept the rules to unlock the community.',
  },
  {
    key: 'announcements',
    name: '📢・announcements',
    kind: 'announcement',
    category: 'cat_start',
    stage: 'prelaunch',
    topic:
      'Official REBORN news, development updates and events. Follow this channel to get updates in your server.',
  },
  {
    key: 'choose_roles',
    name: '🎭・choose-roles',
    kind: 'text',
    category: 'cat_start',
    stage: 'prelaunch',
    topic: 'Getting started, interests and opt-in notifications. Change them any time.',
    overwrites: [
      { target: '@everyone', deny: ['ViewChannel'] },
      { target: 'role:verified', allow: ['ViewChannel'] },
      ...STAFF_VIEW,
    ],
  },

  // COMMUNITY
  {
    key: 'general',
    name: '💬・general',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Main conversation. Keep it friendly, keep it useful.',
  },
  {
    key: 'introductions',
    name: '👤・introductions',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Who you are, what you build, what you are looking for. One introduction per member.',
    slowmode: 21600,
  },
  {
    key: 'web3_talk',
    name: '🌐・web3-talk',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic: 'Protocols, infrastructure, market structure. No shilling, no price calls.',
    slowmode: 5,
  },
  {
    key: 'ama_sessions',
    name: '🎤・ama-sessions',
    kind: 'forum',
    category: 'cat_community',
    stage: 'scale',
    topic: 'Archive of AMA sessions. Each session has its own post with questions and answers.',
    overwrites: botOnlyPosts,
    forum: { botOnlyPosts: true, layout: 1, sort: 1, tags: [{ name: 'Upcoming' }, { name: 'Archived' }] },
  },
  {
    // Auxiliary promotion channel: visible only to members who opted in to Bump Reminder, staff and DISBOARD,
    // so it never adds to the core navigation.
    key: 'bump',
    name: '🔔・bump',
    kind: 'text',
    category: 'cat_community',
    stage: 'prelaunch',
    topic:
      'Help REBORN grow: run /bump (DISBOARD) when it is available. Visible to members with Bump Reminder. Commands only.',
    overwrites: [
      {
        target: 'role:verified',
        deny: ['ViewChannel', 'CreatePublicThreads', 'SendMessagesInThreads', 'AttachFiles'],
      },
      // Members need Send Messages to open the command box; REBORN Bot removes plain chat messages here.
      {
        target: 'role:bump_reminder',
        allow: ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'UseApplicationCommands'],
        deny: ['CreatePublicThreads', 'SendMessagesInThreads', 'AttachFiles'],
      },
      {
        target: 'role:int_disboard',
        allow: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'],
      },
    ],
  },

  // BUILDERS & MARKETPLACE
  {
    key: 'showcase',
    name: '🚀・project-showcase',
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
    // Merges find-a-cofounder and build-in-public. Reuses the former find-a-cofounder forum.
    key: 'networking',
    formerKeys: ['find_cofounder'],
    name: '🤝・networking',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic: [
      'Find cofounders, developers and collaborators, or build in public. Pick a tag for every post.',
      'Structured cofounder requests: /cofounder. Reply in the post first; move to DMs only by mutual consent.',
      'Never pay to "join" a team.',
    ].join('\n'),
    overwrites: memberPosts,
    forum: {
      layout: 1,
      sort: 0,
      requireTag: true,
      tags: [
        { name: 'Find a Cofounder' },
        { name: 'Looking for Developers' },
        { name: 'Collaboration' },
        { name: 'Build in Public' },
        { name: 'Filled', moderated: true },
      ],
    },
  },
  {
    // One forum for selling, buying, revivals and discussion. Reuses the former project-revival forum.
    // Selling / Buying / Project Revival are moderated tags: only REBORN Bot (structured /listing submissions) and
    // staff can apply them, so members cannot publish an unstructured "offer".
    key: 'marketplace',
    formerKeys: ['project_revival'],
    name: '♻️・marketplace',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'prelaunch',
    topic: [
      'Community marketplace. Listings are community submissions, not verified REBORN offers.',
      'Selling, Buying and Project Revival posts are created with /listing (structured, reviewed).',
      'Use the Discussion tag for questions, valuations and handovers. Never send funds via DM.',
    ].join('\n'),
    overwrites: memberPosts,
    slowmode: 10,
    forum: {
      layout: 1,
      sort: 0,
      requireTag: true,
      tags: [
        { name: 'Selling', moderated: true },
        { name: 'Buying', moderated: true },
        { name: 'Project Revival', moderated: true },
        { name: 'Discussion' },
        { name: 'SaaS' },
        { name: 'Web3' },
        { name: 'Mobile' },
        { name: 'Community' },
        { name: 'Content' },
        { name: 'Other' },
        { name: 'Sold', moderated: true },
        { name: 'Revived', moderated: true },
        { name: 'Closed', moderated: true },
      ],
    },
  },
  {
    key: 'services_hiring',
    name: '💼・services-and-hiring',
    kind: 'forum',
    category: 'cat_builders',
    stage: 'scale',
    topic: 'Offer services or hire builders. No upfront payment requests in public threads.',
    overwrites: memberPosts,
    forum: {
      layout: 1,
      sort: 1,
      requireTag: true,
      tags: [{ name: 'Hiring' }, { name: 'For Hire' }, { name: 'Audit' }],
    },
  },

  // SUPPORT
  {
    // Merges feature-requests and feedback. /suggest posts land here with the Suggestion tag and vote buttons.
    key: 'feedback',
    name: '💡・feedback',
    kind: 'forum',
    category: 'cat_support',
    stage: 'prelaunch',
    topic: [
      'Feature requests, bug reports and suggestions for REBORN. Pick a tag for every post.',
      'Structured suggestions with voting: /suggest. Private feedback: /feedback. Status tags are set by the team.',
    ].join('\n'),
    overwrites: memberPosts,
    forum: {
      layout: 1,
      sort: 0,
      requireTag: true,
      tags: [
        { name: 'Feature Request' },
        { name: 'Bug Report' },
        { name: 'Suggestion' },
        { name: 'Under Review', moderated: true },
        { name: 'Planned', moderated: true },
        { name: 'Shipped', moderated: true },
        { name: 'Declined', moderated: true },
      ],
    },
  },
  {
    // One support entry point: tickets (private threads), scam reports and FAQ. Reuses the former support-tickets
    // channel, so existing ticket threads stay where they are.
    key: 'support',
    formerKeys: ['support_tickets'],
    name: '🎫・support',
    kind: 'text',
    category: 'cat_support',
    stage: 'prelaunch',
    topic:
      'Open a private ticket, report a scam or read the FAQ. Tickets are private threads only you and staff see.',
    overwrites: [
      {
        target: '@everyone',
        deny: ['SendMessages', 'CreatePublicThreads', 'CreatePrivateThreads'],
      },
      {
        target: 'role:verified',
        // Ticket openers reply inside their private thread, which needs Send Messages in Threads.
        allow: ['SendMessagesInThreads'],
        deny: ['SendMessages', 'CreatePublicThreads', 'CreatePrivateThreads'],
      },
      ...staffCanPost,
      BOT_ACCESS,
    ],
  },

  // VOICE
  {
    key: 'voice_lounge',
    name: '🔊 Community Lounge',
    kind: 'voice',
    category: 'cat_voice',
    stage: 'prelaunch',
    userLimit: 25,
  },
  {
    key: 'voice_cowork',
    name: '🔊 Coworking',
    kind: 'voice',
    category: 'cat_voice',
    stage: 'launch',
    userLimit: 15,
  },
  { key: 'stage_townhall', name: '🎙️ Town Hall', kind: 'stage', category: 'cat_voice', stage: 'scale' },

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

  // ARCHIVE — retired by the Pre-Launch restructure. Same keys and types as before; moved and hidden, never deleted.
  archived({
    key: 'getting_started',
    name: 'getting-started',
    kind: 'text',
    topic: 'How this server works and where to begin.',
  }),
  archived({
    key: 'about',
    name: 'about-reborn',
    kind: 'text',
    topic: 'What REBORN is, who it is for, and how it works.',
  }),
  archived({
    key: 'roadmap',
    name: 'roadmap',
    kind: 'text',
    topic: 'Where REBORN is heading. Updated by the team.',
  }),
  archived({
    key: 'dev_updates',
    name: 'development-updates',
    kind: 'announcement',
    topic: 'Build log from the REBORN team: shipped features, fixes and progress.',
  }),
  archived({
    key: 'feature_requests',
    name: 'feature-requests',
    kind: 'forum',
    topic: 'Feature requests before the restructure. New suggestions go to the feedback forum.',
    forum: {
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
  }),
  archived({
    key: 'off_topic',
    name: 'off-topic',
    kind: 'text',
    topic: 'Everything else. Rules still apply.',
  }),
  archived({
    key: 'build_in_public',
    name: 'build-in-public',
    kind: 'forum',
    topic:
      'Build logs before the restructure. New build logs go to the networking forum (Build in Public tag).',
    forum: {
      layout: 1,
      sort: 0,
      tags: [{ name: 'Progress' }, { name: 'Milestone' }, { name: 'Launch' }, { name: 'Feedback Wanted' }],
    },
  }),
  archived({
    key: 'developer_talk',
    name: 'developer-talk',
    kind: 'text',
    topic: 'Engineering talk: stacks, smart contracts, infra, code review.',
  }),
  archived({
    key: 'marketplace_discussion',
    name: 'marketplace-discussion',
    kind: 'text',
    topic: 'Marketplace talk before the restructure. Continue in the marketplace forum (Discussion tag).',
  }),
  archived({
    key: 'faq',
    name: 'faq',
    kind: 'text',
    topic: 'Answers to common questions. Now in the support panel.',
  }),
  archived({
    key: 'report_scam',
    name: 'report-a-scam',
    kind: 'text',
    topic: 'Scam reports. Now a button in the support panel and the Report message app.',
  }),
  archived({
    key: 'events',
    name: 'events',
    kind: 'text',
    topic: 'Events. Now announced in announcements and Discord Events.',
  }),
  archived({ key: 'voice_builders', name: 'Builders Room', kind: 'voice' }),
];

export function channelSpec(key: string): ChannelSpec {
  const spec = CHANNELS.find((c) => c.key === key);
  if (!spec) throw new Error(`Unknown channel key: ${key}`);
  return spec;
}
