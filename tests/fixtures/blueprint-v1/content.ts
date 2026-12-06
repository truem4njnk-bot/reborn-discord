import { BRAND, COMMUNITY_DISCLAIMER } from '../../../src/config/brand.js';
import { CID } from '../../../src/config/customIds.js';
import type { MessageSpec } from '../../../src/config/blueprint/types.js';
import { stageIndex } from '../../../src/config/blueprint/types.js';

const C = BRAND.colors;

export const RULES: { title: string; body: string }[] = [
  {
    title: 'Respect everyone',
    body: 'No harassment, hate speech, discrimination or personal attacks. Disagree with ideas, not people.',
  },
  {
    title: 'No scams, no impersonation',
    body: 'REBORN staff never DM you first and never ask for seed phrases, private keys, wallet connections, passwords or payments. Impersonating staff or projects results in a permanent ban.',
  },
  {
    title: 'No unsolicited promotion',
    body: 'Self-promotion belongs in #project-showcase and #build-in-public. No DM advertising, no referral links, no unsolicited token or NFT promotion.',
  },
  {
    title: 'No spam',
    body: 'No repeated messages, mass mentions, chain messages or Discord invite links to other servers.',
  },
  {
    title: 'Marketplace posts are community submissions',
    body: 'Listings and requests posted here are not verified REBORN offers. Only list projects you own or are authorized to sell. Never send funds through DMs and never accept pressure to "act now".',
  },
  {
    title: 'Legal and original content only',
    body: 'No stolen code, leaked data, pirated assets or illegal content. No sharing of private information about others.',
  },
  {
    title: 'No financial advice or shilling',
    body: 'Discussion is welcome. Price calls, pump talk and investment advice are not.',
  },
  {
    title: 'Right place, right language',
    body: 'Keep topics in their channels. Public channels are English only so everyone can follow and moderate.',
  },
  {
    title: 'Follow Discord rules',
    body: 'Discord Terms of Service (discord.com/terms) and Community Guidelines (discord.com/guidelines) apply at all times.',
  },
];

export const ENFORCEMENT =
  'Moderators may remove content and apply warnings, timeouts or bans. Typical path: warning → timeout → ban. Scams, impersonation and hate speech can lead to an immediate ban. Appeals: open a ticket in #support-tickets.';

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is REBORN?',
    a: 'A crypto-native marketplace where digital projects can be bought, sold, acquired and brought back to life. The platform is currently in pre-launch.',
  },
  {
    q: 'Can I buy or sell a project today?',
    a: 'Not on the platform yet. Until launch, the community can discuss revivals and acquisitions here. Community posts are not verified offers.',
  },
  {
    q: 'Will REBORN ever ask for my seed phrase or wallet?',
    a: 'Never. Nobody from REBORN will ask for seed phrases, private keys, wallet connections or payments in Discord. Report anyone who does in #report-a-scam.',
  },
  {
    q: 'Is there a token or airdrop?',
    a: 'Any official news is published only in #announcements and on X (@RebornMarketApp). Treat any other claim as a scam.',
  },
  {
    q: 'How do I become an Early Supporter?',
    a: 'Join during pre-launch and contribute: feedback, feature requests, helping others. The team grants the role; it cannot be requested or bought.',
  },
  {
    q: 'How do I get help?',
    a: 'Open a private ticket in #support-tickets or use /ticket.',
  },
];

function footer(): string {
  return BRAND.footer;
}

export const MESSAGES: MessageSpec[] = [
  {
    key: 'msg_welcome',
    channel: 'welcome',
    stage: 'prelaunch',
    pin: true,
    build: (m) => ({
      embeds: [
        {
          title: 'Welcome to REBORN',
          color: C.electricBlue,
          description: [
            `**${BRAND.taglines.primary}**`,
            '',
            'REBORN is a crypto-native marketplace to buy, sell, acquire and revive digital projects. This is the official community for founders, developers, indie hackers, buyers and sellers.',
            '',
            '**Get access in under a minute**',
            `1. Read ${m.channel('rules')}`,
            '2. Press **Verify** below and accept the rules',
            '3. Choose your interests to personalize the server',
          ].join('\n'),
          fields: [
            {
              name: 'Official links',
              value: `X: ${BRAND.x.url}\nAnnouncements: ${m.channel('announcements')}`,
            },
            {
              name: 'Safety',
              value:
                'We never ask for seed phrases, private keys, wallet connections or payments. Staff never DM first.',
            },
          ],
          footer: footer(),
        },
      ],
      rows: [[{ customId: CID.onboardingStart, label: 'Verify', style: 'primary' }]],
    }),
  },
  {
    key: 'msg_rules',
    channel: 'rules',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Community Rules',
          color: C.electricBlue,
          description: RULES.map((r, i) => `**${i + 1}. ${r.title}**\n${r.body}`).join('\n\n'),
        },
        {
          title: 'Enforcement',
          color: C.cobaltBlue,
          description: ENFORCEMENT,
          footer: footer(),
        },
      ],
      rows: [[{ customId: CID.onboardingStart, label: 'Accept rules and verify', style: 'primary' }]],
    }),
  },
  {
    key: 'msg_getting_started',
    channel: 'getting_started',
    stage: 'prelaunch',
    pin: true,
    build: (m) => ({
      embeds: [
        {
          title: 'Getting Started',
          color: C.electricBlue,
          description: 'A short map of the server. Start with an introduction, then go where your work is.',
          fields: [
            {
              name: 'Introduce yourself',
              value: `${m.channel('introductions')}: who you are and what you build.`,
            },
            {
              name: 'Follow REBORN',
              value: `${m.channel('announcements')} · ${m.channel('roadmap')} · ${m.channel('dev_updates')}`,
            },
            {
              name: 'Shape the product',
              value: `${m.channel('feature_requests')} with /suggest · ${m.channel('feedback')} or /feedback for private notes`,
            },
            {
              name: 'Builders',
              value: `${m.channel('build_in_public')} · ${m.channel('showcase')} (/showcase) · ${m.channel('find_cofounder')} (/cofounder)`,
            },
            {
              name: 'Marketplace',
              value:
                stageIndex(m.stage) >= stageIndex('launch')
                  ? `${m.channel('sell_project')} · ${m.channel('looking_to_buy')} · ${m.channel('project_revival')} — use /listing`
                  : `${m.channel('marketplace_discussion')} · ${m.channel('project_revival')} — use /listing revive`,
            },
            { name: 'Help', value: `${m.channel('faq')} · ${m.channel('support_tickets')} · /help` },
            {
              name: 'Personalize',
              value: `${m.channel('choose_roles')}: interests and opt-in notifications.`,
            },
          ],
          footer: footer(),
        },
      ],
    }),
  },
  {
    key: 'msg_roles',
    channel: 'choose_roles',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Choose Your Roles',
          color: C.electricBlue,
          description: [
            '**Interests** help members find the right people. They grant no permissions.',
            '**Notifications** are opt-in. You only get pinged for what you choose.',
          ].join('\n'),
          fields: [
            { name: 'Event Alerts', value: 'AMAs, Spaces, office hours.', inline: true },
            { name: 'Bump Reminder', value: 'When the next DISBOARD bump is available.', inline: true },
          ],
          footer: footer(),
        },
      ],
      rows: [
        {
          customId: CID.rolesInterests,
          placeholder: 'Select your interests',
          minValues: 0,
          maxValues: 4,
          options: [
            {
              label: 'Founder / Builder',
              value: 'founder_builder',
              description: 'Building or running a project',
            },
            { label: 'Developer', value: 'developer', description: 'Writing code, shipping products' },
            { label: 'Buyer', value: 'buyer', description: 'Looking to acquire projects' },
            { label: 'Seller', value: 'seller', description: 'Looking to sell or hand over a project' },
          ],
        },
        [
          { customId: `${CID.rolesToggle}:event_alerts`, label: 'Event Alerts', style: 'secondary' },
          { customId: `${CID.rolesToggle}:bump_reminder`, label: 'Bump Reminder', style: 'secondary' },
        ],
      ],
    }),
  },
  {
    key: 'msg_about',
    channel: 'about',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'About REBORN',
          color: C.electricBlue,
          description: [
            `**${BRAND.taglines.primary}**`,
            '',
            'Thousands of good projects stall every year: the founder moves on, funding runs out, the team splits. The code, users and brand still have value. REBORN is a crypto-native marketplace where those projects can be bought, sold, acquired and revived by people ready to continue them.',
          ].join('\n'),
          fields: [
            { name: 'Buy', value: 'Acquire projects with existing code, users or brand.', inline: true },
            { name: 'Sell', value: 'Hand over work you no longer have time for.', inline: true },
            { name: 'Revive', value: 'Give stalled projects a second life.', inline: true },
            {
              name: 'Who it is for',
              value:
                'Web3 founders, developers, indie hackers, startup founders, project owners, buyers and builders.',
            },
            { name: 'Status', value: 'Pre-launch. Follow #announcements and X for launch news.' },
            { name: 'Official channels', value: `X: ${BRAND.x.url}` },
          ],
          footer: footer(),
        },
      ],
    }),
  },
  {
    key: 'msg_roadmap',
    channel: 'roadmap',
    stage: 'prelaunch',
    pin: true,
    build: (m) => ({
      embeds: [
        {
          title: 'Roadmap',
          color: C.electricBlue,
          description:
            'High-level phases. Dates are announced only when they are firm. Detailed progress is posted in development updates.',
          fields: [
            {
              name: `Phase 1 · Pre-Launch${m.stage === 'prelaunch' ? ' (current)' : ''}`,
              value: 'Community foundation, early supporters, product feedback, revival discussions.',
            },
            {
              name: `Phase 2 · Public Launch${m.stage === 'launch' ? ' (current)' : ''}`,
              value: 'Marketplace opens. Project listings, buyer requests, structured handovers.',
            },
            {
              name: `Phase 3 · Scale${m.stage === 'scale' ? ' (current)' : ''}`,
              value: 'AMAs, success stories, services and hiring, deeper builder programs.',
            },
          ],
          footer: footer(),
        },
      ],
    }),
  },
  {
    key: 'msg_faq',
    channel: 'faq',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Frequently Asked Questions',
          color: C.electricBlue,
          fields: FAQ.map((f) => ({ name: f.q, value: f.a })),
          footer: footer(),
        },
      ],
    }),
  },
  {
    key: 'msg_tickets',
    channel: 'support_tickets',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Support Tickets',
          color: C.electricBlue,
          description:
            'Open a private ticket. Only you and the team can see it. One open ticket per member; please include as much detail as you can.',
          fields: [
            { name: 'General support', value: 'Questions about REBORN or this server.', inline: true },
            { name: 'Bug report', value: 'Something broken on the website or bot.', inline: true },
            { name: 'Marketplace inquiry', value: 'Listings, acquisitions, partnerships.', inline: true },
            { name: 'Scam report', value: 'Scams, phishing or impersonation.', inline: true },
          ],
          footer: 'Never share seed phrases, private keys or passwords, not even in tickets.',
        },
      ],
      rows: [
        {
          customId: CID.ticketOpen,
          placeholder: 'Select a ticket type',
          minValues: 1,
          maxValues: 1,
          options: [
            { label: 'General support', value: 'general' },
            { label: 'Bug report', value: 'bug' },
            { label: 'Marketplace inquiry', value: 'marketplace' },
            { label: 'Scam report', value: 'scam' },
          ],
        },
      ],
    }),
  },
  {
    key: 'msg_report',
    channel: 'report_scam',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Report a Scam',
          color: C.cobaltBlue,
          description:
            'Reports are private and go straight to moderators. You can also right-click any message → Apps → **Report message**.',
          fields: [
            {
              name: 'Common scams',
              value: [
                '- Fake "support" DMs asking you to verify or sync a wallet',
                '- Airdrop, mint or giveaway links you did not expect',
                '- Accounts impersonating REBORN staff or partners',
                '- Buyers or sellers asking for payment outside an agreed process',
              ].join('\n'),
            },
            {
              name: 'Remember',
              value:
                'REBORN never asks for seed phrases, private keys, wallet connections or payments on Discord.',
            },
          ],
          footer: footer(),
        },
      ],
      rows: [[{ customId: CID.reportOpen, label: 'Report privately', style: 'danger' }]],
    }),
  },
  {
    key: 'msg_marketplace',
    channel: 'marketplace_discussion',
    stage: 'prelaunch',
    pin: true,
    build: (m) => {
      const launched = stageIndex(m.stage) >= stageIndex('launch');
      return {
        embeds: [
          {
            title: 'Marketplace Guidelines',
            color: C.electricBlue,
            description: [
              launched
                ? 'Structured community submissions for selling, buying and reviving projects.'
                : 'The REBORN marketplace is not live yet. Until launch, this space is for discussion and revival proposals.',
              '',
              COMMUNITY_DISCLAIMER,
            ].join('\n'),
            fields: [
              {
                name: 'Before you post',
                value: [
                  '- Only submit projects you own or are authorized to represent',
                  '- Be precise: stack, traction, reason for selling, what is included',
                  '- No upfront payments, no pressure tactics, no off-platform escrow offers',
                ].join('\n'),
              },
              {
                name: 'Who can submit',
                value:
                  'Structured submissions require the Community Member role (earned through participation) to keep throwaway accounts out.',
              },
            ],
            footer: footer(),
          },
        ],
        rows: [
          launched
            ? [
                { customId: `${CID.listingOpen}:sell`, label: 'Sell a project', style: 'primary' },
                { customId: `${CID.listingOpen}:buy`, label: 'Looking to buy', style: 'secondary' },
                { customId: `${CID.listingOpen}:revive`, label: 'Propose a revival', style: 'secondary' },
              ]
            : [{ customId: `${CID.listingOpen}:revive`, label: 'Propose a revival', style: 'primary' }],
        ],
      };
    },
  },
  {
    key: 'msg_bump',
    channel: 'bump',
    stage: 'prelaunch',
    pin: true,
    build: (m) => ({
      embeds: [
        {
          title: 'Grow REBORN with DISBOARD',
          color: C.electricBlue,
          description: [
            'Bumping moves REBORN to the top of the DISBOARD listing so more builders can find us.',
            '',
            '**How**: type `/bump` here and pick the DISBOARD command. It can be used once every 2 hours.',
            `**Reminders**: opt in to the Bump Reminder role in ${m.channel('choose_roles')} or with the button below. Only people who opted in are pinged.`,
          ].join('\n'),
          footer:
            'Bumping is voluntary and never rewarded. Plain chat messages here are removed automatically.',
        },
      ],
      rows: [
        [{ customId: `${CID.rolesToggle}:bump_reminder`, label: 'Toggle Bump Reminder', style: 'secondary' }],
      ],
    }),
  },
  {
    key: 'msg_events',
    channel: 'events',
    stage: 'prelaunch',
    pin: true,
    build: (m) => ({
      embeds: [
        {
          title: 'Events',
          color: C.electricBlue,
          description: `AMAs, Spaces, office hours and builder sessions are announced here and in the server Events tab. Opt in to Event Alerts in ${m.channel('choose_roles')}.`,
          footer: footer(),
        },
      ],
      rows: [
        [{ customId: `${CID.rolesToggle}:event_alerts`, label: 'Toggle Event Alerts', style: 'secondary' }],
      ],
    }),
  },
];
