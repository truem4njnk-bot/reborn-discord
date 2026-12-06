import { BRAND } from '../brand.js';
import { CID } from '../customIds.js';
import type { EmbedSpec, MentionResolver, MessageSpec, Stage } from './types.js';
import { stageIndex } from './types.js';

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
    body: 'Self-promotion belongs in the project showcase and the networking forum (Build in Public tag). No DM advertising, no referral links, no unsolicited token or NFT promotion.',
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
  'Moderators may remove content and apply warnings, timeouts or bans. Typical path: warning → timeout → ban. Scams, impersonation and hate speech can lead to an immediate ban. Appeals: open a ticket in the support channel.';

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is REBORN?',
    a: 'A crypto-native marketplace where digital projects can be bought, sold, acquired and brought back to life. The platform is currently in pre-launch.',
  },
  {
    q: 'Can I buy or sell a project today?',
    a: 'Not on the platform yet. Until launch, the community can propose revivals and discuss acquisitions in the marketplace forum. Community posts are not verified offers.',
  },
  {
    q: 'Will REBORN ever ask for my seed phrase or wallet?',
    a: 'Never. Nobody from REBORN will ask for seed phrases, private keys, wallet connections or payments in Discord. Report anyone who does with the Report a scam button in the support channel.',
  },
  {
    q: 'Is there a token or airdrop?',
    a: 'Official news is published only in the announcements channel and on X (@RebornMarketApp). Treat any other claim as a scam.',
  },
  {
    q: 'How do I become an Early Supporter?',
    a: 'Join during pre-launch and contribute: feedback, feature requests, helping others. The team grants the role; it cannot be requested or bought.',
  },
  {
    q: 'How do I get help?',
    a: 'Open a private ticket in the support channel or use /ticket open.',
  },
];

function footer(): string {
  return BRAND.footer;
}

/** "About REBORN" and "Roadmap" content, shown in the welcome panel (formerly #about-reborn and #roadmap). */
function aboutEmbed(): EmbedSpec {
  return {
    title: 'About REBORN',
    color: C.cobaltBlue,
    description:
      'Good projects stall every year: the founder moves on, funding runs out, the team splits. The code, users and brand still have value. REBORN is where those projects are bought, sold, taken over and revived by people ready to continue them.',
    fields: [
      { name: 'Buy', value: 'Acquire projects with existing code, users or brand.', inline: true },
      { name: 'Sell', value: 'Hand over work you no longer have time for.', inline: true },
      { name: 'Revive', value: 'Give stalled projects a second life.', inline: true },
      {
        name: 'Who it is for',
        value:
          'Web3 founders, developers, indie hackers, startup founders, project owners, buyers and builders.',
      },
    ],
  };
}

function roadmapEmbed(m: MentionResolver): EmbedSpec {
  const now = (s: Stage) => (m.stage === s ? ' · current' : '');
  return {
    title: 'Roadmap',
    color: C.cobaltBlue,
    description: `Dates are announced only when they are firm. Progress is posted in ${m.channel('announcements')}.`,
    fields: [
      {
        name: `1 · Pre-Launch${now('prelaunch')}`,
        value: 'Community foundation, early supporters, product feedback, revival proposals.',
      },
      {
        name: `2 · Public Launch${now('launch')}`,
        value: 'Marketplace opens: project listings, buyer requests, structured handovers.',
      },
      { name: `3 · Scale${now('scale')}`, value: 'AMAs, services and hiring, deeper builder programs.' },
    ],
    footer: footer(),
  };
}

export const MESSAGES: MessageSpec[] = [
  {
    // One message: welcome + about + roadmap, with the Verify button at the bottom where the channel opens.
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
            'The official community of REBORN, the crypto-native marketplace to buy, sell and revive digital projects. Pre-launch.',
            '',
            '**Get access in under a minute**',
            `1. Read ${m.channel('rules')}`,
            '2. Press **Verify** and accept the rules',
            '3. Choose your interests to personalize the server',
          ].join('\n'),
          fields: [
            {
              name: 'Official links',
              value: `X: ${BRAND.x.url}\nNews: ${m.channel('announcements')}`,
              inline: true,
            },
            {
              name: 'Safety',
              value:
                'We never ask for seed phrases, private keys, wallet connections or payments. Staff never DM first.',
              inline: true,
            },
          ],
        },
        aboutEmbed(),
        roadmapEmbed(m),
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
    // Getting started map + role selection (formerly #getting-started and the roles panel).
    key: 'msg_roles',
    channel: 'choose_roles',
    stage: 'prelaunch',
    pin: true,
    build: (m) => {
      const launched = stageIndex(m.stage) >= stageIndex('launch');
      return {
        embeds: [
          {
            title: 'Getting Started',
            color: C.electricBlue,
            description: 'One purpose per channel. Start with an introduction, then go where your work is.',
            fields: [
              {
                name: 'Talk',
                value: `${m.channel('general')} · ${m.channel('introductions')} · ${m.channel('web3_talk')}`,
              },
              {
                name: 'Build',
                value: `${m.channel('showcase')} with /showcase · ${m.channel('networking')} for cofounders, collaborators and build logs (/cofounder)`,
              },
              {
                name: 'Marketplace',
                value: launched
                  ? `${m.channel('marketplace')}: /listing sell, buy or revive. Discussion posts welcome.`
                  : `${m.channel('marketplace')}: propose revivals with /listing revive and discuss acquisitions. Listings open at public launch.`,
              },
              {
                name: 'Shape REBORN',
                value: `${m.channel('feedback')}: feature requests, bugs, /suggest with voting · /feedback for private notes`,
              },
              { name: 'Help', value: `${m.channel('support')}: tickets, scam reports, FAQ · /help` },
              {
                name: 'Events',
                value: `Announced in ${m.channel('announcements')} and the server Events tab. Opt in to Event Alerts below.`,
              },
            ],
          },
          {
            title: 'Choose Your Roles',
            color: C.cobaltBlue,
            description: [
              '**Interests** help members find the right people. They grant no permissions.',
              '**Notifications** are opt-in. You are only pinged for what you choose.',
            ].join('\n'),
            fields: [
              { name: 'Event Alerts', value: 'AMAs, Spaces, office hours.', inline: true },
              {
                name: 'Bump Reminder',
                value: 'Unlocks the bump channel and pings you when a DISBOARD bump is available.',
                inline: true,
              },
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
      };
    },
  },
  {
    // One support panel: tickets, scam reports and FAQ. Same key as the former ticket panel, edited in place.
    key: 'msg_tickets',
    channel: 'support',
    stage: 'prelaunch',
    pin: true,
    build: () => ({
      embeds: [
        {
          title: 'Support',
          color: C.electricBlue,
          description:
            'Choose what you need. Tickets and reports are private: only you and the team can see them.',
          fields: [
            {
              name: 'Open a ticket',
              value: 'General support, bug reports or marketplace inquiries. One open ticket per member.',
            },
            {
              name: 'Report a scam',
              value:
                'Fake support DMs, wallet "verification", unexpected airdrop links, impersonation. Or right-click a message → Apps → **Report message**.',
            },
            { name: 'FAQ', value: 'Quick answers to the most common questions.' },
          ],
          footer:
            'REBORN never asks for seed phrases, private keys, wallet connections or payments. Not even in tickets.',
        },
      ],
      rows: [
        {
          customId: CID.ticketOpen,
          placeholder: 'Open a private ticket…',
          minValues: 1,
          maxValues: 1,
          options: [
            {
              label: 'General support',
              value: 'general',
              description: 'Questions about REBORN or this server',
            },
            { label: 'Bug report', value: 'bug', description: 'Something broken on the website or bot' },
            {
              label: 'Marketplace inquiry',
              value: 'marketplace',
              description: 'Listings, acquisitions, partnerships',
            },
            { label: 'Scam report', value: 'scam', description: 'Scams, phishing or impersonation' },
          ],
        },
        [
          { customId: CID.reportOpen, label: 'Report a scam', style: 'danger' },
          { customId: CID.supportFaq, label: 'FAQ', style: 'secondary' },
        ],
      ],
    }),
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
            `**Reminders**: only members with the Bump Reminder role see this channel and get pinged. Opt out below or in ${m.channel('choose_roles')}.`,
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
];

/** FAQ shown privately by the support panel's FAQ button and /help. */
export function faqEmbed(): EmbedSpec {
  return {
    title: 'Frequently Asked Questions',
    color: C.electricBlue,
    fields: FAQ.map((f) => ({ name: f.q, value: f.a })),
    footer: footer(),
  };
}
