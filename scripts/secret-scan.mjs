#!/usr/bin/env node
// Scans files tracked (or staged) by git for secrets. Exit 1 on findings. No dependencies.
import { execSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const PATTERNS = [
  ['Discord bot token', /[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,40}/],
  ['Private key', /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ['Assigned DISCORD_TOKEN', /^\s*DISCORD_TOKEN\s*=\s*\S{20,}/m],
  ['Generic API key assignment', /(api[_-]?key|secret|password)\s*[:=]\s*['"][A-Za-z0-9_-]{24,}['"]/i],
  ['Discord webhook URL', /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{30,}/],
];
const ALLOW = [/^tests\//, /^scripts\/secret-scan\.mjs$/, /^package-lock\.json$/];

const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const findings = [];
for (const f of files) {
  if (/(^|\/)\.env$/.test(f) || /(^|\/)\.env\.(?!example$)/.test(f))
    findings.push(`${f}: .env file must never be committed`);
  if (ALLOW.some((r) => r.test(f))) continue;
  let text;
  try {
    if (statSync(f).size > 2_000_000) continue;
    text = readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  for (const [name, re] of PATTERNS) if (re.test(text)) findings.push(`${f}: ${name}`);
}
if (findings.length) {
  console.error(`Secret scan FAILED:\n- ${findings.join('\n- ')}`);
  process.exit(1);
}
console.log(`Secret scan passed (${files.length} files).`);
