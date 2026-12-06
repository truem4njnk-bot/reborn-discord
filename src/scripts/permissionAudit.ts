import { BLUEPRINT, validateBlueprint } from '../config/blueprint/index.js';
import { DANGEROUS_PERMS } from '../config/blueprint/roles.js';
import { EXTERNAL_BOTS } from '../config/externalBots.js';
import { BUILD_PERMS, RUNTIME_ALL } from '../config/permissions.js';
import { blueprintPermissionLockouts } from '../builder/blueprintPermissions.js';
import { mergeOverwrites } from '../builder/desired.js';
import { PERSONAS, visibleChannels } from '../builder/visibility.js';
import { STAGES, STAGE_LABELS } from '../config/blueprint/types.js';

/**
 * Static permission audit of the blueprint. Fails (exit 1) on:
 * - blueprint reference errors
 * - interest/notification/status roles carrying any permission considered dangerous
 * - @everyone holding dangerous permissions
 * - private categories readable by @everyone
 * - external bots requesting Administrator
 * - runtime profile containing Administrator
 * - private or archived channels visible to non-staff members
 * - more than 13 channels visible to a verified member at Pre-Launch
 * - a category or channel Discord would reject with "Missing Permissions" for a bot holding only BUILD permissions
 */
const PRIVATE_CATEGORIES = new Set(['cat_team', 'cat_systems', 'cat_archive', 'cat_marketplace']);
const problems: string[] = [
  ...validateBlueprint(BLUEPRINT),
  ...blueprintPermissionLockouts(BLUEPRINT, BUILD_PERMS).map(
    (p) => `Missing Permissions (BUILD profile): ${p}`,
  ),
];
const notes: string[] = [];

for (const r of BLUEPRINT.roles) {
  if (['interest', 'notification', 'status'].includes(r.kind)) {
    const bad = r.permissions.filter((p) => DANGEROUS_PERMS.includes(p));
    if (bad.length) problems.push(`Role ${r.name} (${r.kind}) has dangerous permissions: ${bad.join(', ')}`);
  }
  if (r.permissions.includes('Administrator')) problems.push(`Role ${r.name} uses the Administrator flag`);
}
const evBad = BLUEPRINT.everyonePermissions.filter(
  (p) => DANGEROUS_PERMS.includes(p) || p === 'CreateInstantInvite',
);
if (evBad.length) problems.push(`@everyone has risky permissions: ${evBad.join(', ')}`);

for (const cat of BLUEPRINT.categories) {
  const everyone = cat.overwrites.find((o) => o.target === '@everyone');
  const hidden = everyone?.deny?.includes('ViewChannel');
  if (PRIVATE_CATEGORIES.has(cat.key) && !hidden) problems.push(`${cat.name} is not hidden from @everyone`);
  notes.push(
    `${cat.name.padEnd(24)} ${PRIVATE_CATEGORIES.has(cat.key) ? 'staff only' : hidden ? 'verified members' : 'public (read-only)'}${cat.archived ? ' · kept only if it exists' : ''}`,
  );
}
for (const ch of BLUEPRINT.channels) {
  const cat = BLUEPRINT.categories.find((c) => c.key === ch.category)!;
  const merged = mergeOverwrites(cat.overwrites, ch.overwrites);
  const everyone = merged.find((o) => o.target === '@everyone');
  if (PRIVATE_CATEGORIES.has(cat.key) && !everyone?.deny?.includes('ViewChannel'))
    problems.push(`#${ch.name} in ${cat.name} is visible to @everyone`);
  const bot = merged.find((o) => o.target === 'role:bot');
  if (everyone?.deny?.includes('ViewChannel') && !bot?.allow?.includes('ViewChannel'))
    problems.push(`#${ch.name} hides itself from REBORN Bot`);
}
const memberPersonas = ['New member (unverified)', 'Verified member', 'Verified + Bump Reminder'];
const visibility: string[] = [];
for (const stage of STAGES) {
  for (const [persona, roles] of Object.entries(PERSONAS)) {
    const visible = visibleChannels(stage, roles, { includeArchived: true });
    if (memberPersonas.includes(persona))
      for (const c of visible.filter((x) => PRIVATE_CATEGORIES.has(x.category)))
        problems.push(`${STAGE_LABELS[stage]}: ${c.name} is visible to "${persona}"`);
    visibility.push(`${STAGE_LABELS[stage].padEnd(14)} ${persona.padEnd(26)} ${visible.length}`);
  }
}
const verifiedPre = visibleChannels('prelaunch', PERSONAS['Verified member']!).length;
if (verifiedPre > 13)
  problems.push(`Verified members see ${verifiedPre} channels at Pre-Launch (target: 13)`);

for (const b of EXTERNAL_BOTS)
  if (b.permissions.includes('Administrator')) problems.push(`${b.name} requests Administrator`);
if (RUNTIME_ALL.includes('Administrator')) problems.push('Runtime profile includes Administrator');
if (BUILD_PERMS.includes('Administrator')) problems.push('Build profile includes Administrator');

console.log('REBORN permission audit');
console.log('-----------------------');
for (const n of notes) console.log(`  ${n}`);
console.log('\n  Visible channels per member group (archived channels included where they exist):');
for (const v of visibility) console.log(`  ${v}`);
console.log(`\n  Build profile: ${BUILD_PERMS.length} permissions (no Administrator)`);
console.log(`  Runtime profile: ${RUNTIME_ALL.length} permissions (no Administrator)`);
if (problems.length) {
  console.error(`\nFAILED (${problems.length}):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\nPASSED: no privilege escalation paths found in the blueprint.');
