import { writeFileSync } from 'node:fs';
import { mergeOverwrites } from '../builder/desired.js';
import { PERSONAS, visibleChannels } from '../builder/visibility.js';
import { BLUEPRINT } from '../config/blueprint/index.js';
import { STAGE_LABELS, STAGES, type ChannelSpec } from '../config/blueprint/types.js';
import { EXTERNAL_BOTS } from '../config/externalBots.js';
import { RUNTIME_PERMS, BUILD_PERMS } from '../config/permissions.js';

/** Generates docs/SERVER_STRUCTURE.md from the blueprint so documentation can never drift from the code. */
const roleName = (t: string) =>
  t === '@everyone' ? '@everyone' : (BLUEPRINT.roles.find((r) => `role:${r.key}` === t)?.name ?? t);
const hex = (n: number) => (n ? `#${n.toString(16).padStart(6, '0').toUpperCase()}` : 'none');
const kindLabel: Record<ChannelSpec['kind'], string> = {
  text: 'Text',
  announcement: 'Announcement',
  voice: 'Voice',
  forum: 'Forum',
  stage: 'Stage',
};

function access(ch: ChannelSpec): string {
  const cat = BLUEPRINT.categories.find((c) => c.key === ch.category)!;
  const ow = mergeOverwrites(cat.overwrites, ch.overwrites);
  const everyone = ow.find((o) => o.target === '@everyone');
  const hidden = everyone?.deny?.includes('ViewChannel');
  const viewers = ow
    .filter(
      (o) => o.allow?.includes('ViewChannel') && o.target !== 'role:bot' && !o.target.startsWith('role:int_'),
    )
    .map((o) => roleName(o.target));
  const verified = ow.find((o) => o.target === 'role:verified');
  const readOnly =
    (everyone?.deny?.includes('SendMessages') ?? false) &&
    (verified ? (verified.deny?.includes('SendMessages') ?? false) : true);
  const who = hidden
    ? viewers.includes('Verified Member')
      ? 'Verified members'
      : viewers.join(', ')
    : 'Everyone (incl. unverified)';
  if (ch.archived) return 'Staff only · read-only archive';
  const posting = ch.forum?.botOnlyPosts
    ? 'posts via bot commands, replies open'
    : readOnly
      ? 'read-only (staff post)'
      : 'open';
  const ints = ow
    .filter((o) => o.target.startsWith('role:int_') && o.allow?.includes('SendMessages'))
    .map((o) => roleName(o.target));
  return `${who} · ${posting}${ints.length ? ` · ${ints.join(', ')} may post` : ''}`;
}

const lines: string[] = [
  '# REBORN Discord — Server Structure',
  '',
  '> Generated from `src/config/blueprint` by `npm run docs:structure`. Do not edit by hand.',
  '',
  '## Stages',
  '',
  'Stages are additive. Activating a later stage only creates what is new; nothing is removed.',
  '',
];
for (const stage of STAGES) {
  const chans = BLUEPRINT.channels.filter((c) => c.stage === stage && !c.archived);
  lines.push(
    `- **${STAGE_LABELS[stage]}** (\`${stage}\`): ${chans.length} channel(s)${stage === 'prelaunch' ? '' : ` — ${chans.map((c) => c.name).join(', ')}`}`,
  );
}
lines.push(
  '',
  'Archived channels (retired by the Pre-Launch restructure) are kept only on servers where they already exist: moved to ARCHIVE, hidden from members, read-only for staff. They are never created on a new server.',
  '',
  '## Visible channels per member group',
  '',
  '| Member group | Pre-Launch | Public Launch | Scale |',
  '|---|---|---|---|',
);
for (const [persona, roles] of Object.entries(PERSONAS))
  lines.push(
    `| ${persona} | ${STAGES.map((s) => visibleChannels(s, roles, { includeArchived: true }).length).join(' | ')} |`,
  );
lines.push(
  '',
  'Staff counts include the archive on a migrated server. Discord default channels left from server creation are not managed and not counted (see docs/MIGRATION.md).',
  '',
  '## Categories and channels',
  '',
);
for (const cat of BLUEPRINT.categories) {
  lines.push(
    `### ${cat.name}${cat.archived ? ' (kept only if it exists)' : ''}`,
    '',
    '| Channel | Type | Stage | Access | Purpose |',
    '|---|---|---|---|---|',
  );
  for (const ch of BLUEPRINT.channels.filter((c) => c.category === cat.key)) {
    const name = ch.kind === 'voice' || ch.kind === 'stage' ? ch.name : `#${ch.name}`;
    lines.push(
      `| ${name} | ${kindLabel[ch.kind]}${ch.slowmode ? ` (slowmode ${ch.slowmode}s)` : ''} | ${STAGE_LABELS[ch.stage]} | ${access(ch)} | ${(ch.topic ?? '').replace(/\|/g, '/')} |`,
    );
  }
  lines.push('');
}
lines.push('## Forum tags', '');
for (const ch of BLUEPRINT.channels.filter((c) => c.forum && !c.archived))
  lines.push(
    `- **#${ch.name}**${ch.forum!.requireTag ? ' (tag required)' : ''}: ${ch.forum!.tags.map((t) => (t.moderated ? `${t.name} (bot/staff only)` : t.name)).join(', ')}`,
  );
lines.push(
  '',
  '## Roles (top → bottom)',
  '',
  '| Role | Kind | Color | Self-assignable | Permissions | Description |',
  '|---|---|---|---|---|---|',
);
for (const r of BLUEPRINT.roles)
  lines.push(
    `| ${r.name} | ${r.kind} | ${hex(r.color)} | ${r.selfAssignable ? 'yes' : 'no'} | ${r.permissions.length ? r.permissions.join(', ') : '—'} | ${r.description} |`,
  );
lines.push(
  '',
  `@everyone baseline: ${BLUEPRINT.everyonePermissions.join(', ')}. Visibility is controlled per category.`,
  '',
);
lines.push('## Native AutoMod rules', '', '| Rule | Trigger | Actions |', '|---|---|---|');
const trig: Record<number, string> = {
  1: 'Keyword / regex',
  3: 'Spam',
  4: 'Keyword preset',
  5: 'Mention spam',
  6: 'Member profile',
};
for (const a of BLUEPRINT.automod)
  lines.push(
    `| ${a.name} | ${trig[a.triggerType]} | ${a.actions.join(', ')}${a.optional ? ' (optional)' : ''} |`,
  );
lines.push('', '## Guild settings', '');
const g = BLUEPRINT.guild;
lines.push(
  `- Verification level: ${g.verificationLevel} (Medium: registered on Discord for 5+ minutes)`,
  `- Explicit content filter: ${g.explicitContentFilter} (scan all members)`,
  `- Default notifications: ${g.defaultMessageNotifications ? 'mentions only' : 'all messages'}`,
  `- Community: enabled, rules → rules, updates → #community-updates, safety alerts → #automod-log`,
  `- System messages → #member-log (join messages suppressed; the bot logs joins with invite attribution)`,
  '',
  '## Bot permission profiles',
  '',
  `**Build (temporary):** ${BUILD_PERMS.join(', ')}`,
  '',
  '**Runtime (24/7):**',
  '',
  ...RUNTIME_PERMS.map((p) => `- ${p.perm}${p.optional ? ' (optional)' : ''} — ${p.why}`),
  '',
  '## Integrations',
  '',
  ...EXTERNAL_BOTS.map(
    (b) =>
      `- **${b.name}** (role "Integration: ${b.name}"): ${b.purpose} Requested permissions: ${b.permissions.join(', ')}.`,
  ),
  '',
);
writeFileSync(process.argv[2] ?? 'docs/SERVER_STRUCTURE.md', lines.join('\n'));
console.log('docs/SERVER_STRUCTURE.md generated');
