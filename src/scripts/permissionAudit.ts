import { BLUEPRINT, validateBlueprint } from '../config/blueprint/index.js';
import { DANGEROUS_PERMS } from '../config/blueprint/roles.js';
import { EXTERNAL_BOTS } from '../config/externalBots.js';
import { BUILD_PERMS, RUNTIME_ALL } from '../config/permissions.js';
import { mergeOverwrites } from '../builder/desired.js';

/**
 * Static permission audit of the blueprint. Fails (exit 1) on:
 * - blueprint reference errors
 * - interest/notification/status roles carrying any permission considered dangerous
 * - @everyone holding dangerous permissions
 * - private categories readable by @everyone
 * - external bots requesting Administrator
 * - runtime profile containing Administrator
 */
const problems: string[] = [...validateBlueprint(BLUEPRINT)];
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
  if (cat.name.includes('PRIVATE') && !hidden) problems.push(`${cat.name} is not hidden from @everyone`);
  notes.push(`${cat.name.padEnd(20)} ${hidden ? 'gated' : 'public (read-only)'}`);
}
for (const ch of BLUEPRINT.channels) {
  const cat = BLUEPRINT.categories.find((c) => c.key === ch.category)!;
  const merged = mergeOverwrites(cat.overwrites, ch.overwrites);
  const everyone = merged.find((o) => o.target === '@everyone');
  if (cat.name.includes('PRIVATE') && !everyone?.deny?.includes('ViewChannel'))
    problems.push(`#${ch.name} in ${cat.name} is visible to @everyone`);
  const bot = merged.find((o) => o.target === 'role:bot');
  if (everyone?.deny?.includes('ViewChannel') && !bot?.allow?.includes('ViewChannel'))
    problems.push(`#${ch.name} hides itself from REBORN Bot`);
}
for (const b of EXTERNAL_BOTS)
  if (b.permissions.includes('Administrator')) problems.push(`${b.name} requests Administrator`);
if (RUNTIME_ALL.includes('Administrator')) problems.push('Runtime profile includes Administrator');
if (BUILD_PERMS.includes('Administrator')) problems.push('Build profile includes Administrator');

console.log('REBORN permission audit');
console.log('-----------------------');
for (const n of notes) console.log(`  ${n}`);
console.log(`  Build profile: ${BUILD_PERMS.length} permissions (no Administrator)`);
console.log(`  Runtime profile: ${RUNTIME_ALL.length} permissions (no Administrator)`);
if (problems.length) {
  console.error(`\nFAILED (${problems.length}):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\nPASSED: no privilege escalation paths found in the blueprint.');
