import { EXTERNAL_BOTS } from '../config/externalBots.js';
import { BUILD_PERMS, RUNTIME_ALL, RUNTIME_PERMS, oauthUrl } from '../config/permissions.js';
import { loadDotEnvFile } from '../core/env.js';
import { permBits } from '../core/permissions.js';

/** Prints official Discord OAuth2 invite URLs with explicit, minimal permission sets (never Administrator). */
loadDotEnvFile();
const clientId = process.env.DISCORD_CLIENT_ID;
if (!clientId || !/^\d{17,20}$/.test(clientId)) {
  console.error('Set DISCORD_CLIENT_ID in .env first.');
  process.exit(1);
}
console.log('REBORN Bot — BUILD phase (temporary, for the Server Builder):');
console.log(`  ${oauthUrl(clientId, permBits(BUILD_PERMS))}`);
console.log(`  Permissions: ${BUILD_PERMS.join(', ')}\n`);
console.log('REBORN Bot — RUNTIME (24/7, least privilege). After building, set the bot role to exactly:');
for (const p of RUNTIME_PERMS) console.log(`  - ${p.perm}${p.optional ? ' (optional)' : ''}: ${p.why}`);
console.log(`  Invite URL with runtime permissions: ${oauthUrl(clientId, permBits(RUNTIME_ALL))}\n`);
console.log('Third-party bots (verify the bot name on the consent screen before authorizing):');
for (const b of EXTERNAL_BOTS) {
  console.log(`  ${b.name} — ${b.purpose}`);
  console.log(`    Website: ${b.website}`);
  console.log(`    Scoped invite: ${oauthUrl(b.defaultUserId, permBits(b.permissions))}`);
}
