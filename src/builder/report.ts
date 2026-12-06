import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAGE_LABELS } from '../config/blueprint/types.js';
import type { ExecuteResult } from './executor.js';
import { countByType, type Plan } from './plan.js';

const GROUPS: [string, string[]][] = [
  ['Guild settings', ['guild.update', 'guild.community']],
  ['Roles', ['role.create', 'role.update', 'roles.reorder']],
  ['Channels', ['channel.create', 'channel.update', 'channel.move', 'channels.reorder']],
  ['AutoMod', ['automod.create', 'automod.update']],
  ['Panels & pinned messages', ['message.create', 'message.update']],
  ['Adoptions (existing objects taken under management)', ['resource.adopt']],
  ['DESTRUCTIVE (prune)', ['role.delete', 'channel.delete', 'automod.delete', 'message.delete']],
];

export function renderReport(plan: Plan, result?: ExecuteResult, extra: string[] = []): string {
  const lines: string[] = [];
  const mode = result ? 'Apply report' : 'Dry-run report';
  lines.push(`# REBORN Server Builder — ${mode}`, '');
  lines.push(`- Guild: **${plan.guildName}** (${plan.guildId})`);
  lines.push(`- Stage: **${STAGE_LABELS[plan.stage]}** (\`${plan.stage}\`)`);
  lines.push(`- Plan hash: \`${plan.hash}\``);
  lines.push(`- Generated: ${plan.createdAt}`);
  lines.push(`- Operations: ${plan.ops.length}`);
  if (result) {
    lines.push(`- Run: \`${result.runId}\` — **${result.status}**, ${result.applied} applied`);
    if (result.error) lines.push(`- Error: ${result.error}`);
  }
  lines.push('');
  const counts = countByType(plan.ops);
  if (plan.ops.length === 0)
    lines.push('**No changes.** The server matches the blueprint for this stage.', '');
  else {
    lines.push('## Summary', '', '| Operation | Count |', '|---|---|');
    for (const [type, n] of Object.entries(counts)) lines.push(`| ${type} | ${n} |`);
    lines.push('');
  }
  for (const [title, types] of GROUPS) {
    const ops = plan.ops.filter((o) => types.includes(o.type));
    if (!ops.length) continue;
    lines.push(`## ${title}`, '');
    for (const o of ops) lines.push(`- ${o.summary}`);
    lines.push('');
  }
  if (plan.errors.length) {
    lines.push('## Blocking errors', '');
    for (const e of plan.errors) lines.push(`- ${e}`);
    lines.push('');
  }
  if (plan.warnings.length) {
    lines.push('## Warnings', '');
    for (const w of plan.warnings) lines.push(`- ${w}`);
    lines.push('');
  }
  if (result?.skipped.length) {
    lines.push('## Skipped optional operations', '');
    for (const s of result.skipped) lines.push(`- ${s.op.summary}: ${s.error}`);
    lines.push('');
  }
  if (plan.unmanaged.roles.length || plan.unmanaged.channels.length) {
    lines.push('## Unmanaged objects (left untouched)', '');
    if (plan.unmanaged.roles.length) lines.push(`- Roles: ${plan.unmanaged.roles.join(', ')}`);
    if (plan.unmanaged.channels.length) lines.push(`- Channels: ${plan.unmanaged.channels.join(', ')}`);
    lines.push('');
  }
  if (extra.length) lines.push(...extra, '');
  if (!result && plan.ops.length && !plan.errors.length) {
    lines.push('## Next step', '');
    lines.push('Review every line above. If it is correct, apply exactly this plan:', '');
    lines.push('```bash', `npm run builder -- apply --stage ${plan.stage} --confirm ${plan.hash}`, '```', '');
    lines.push(
      'The apply step recomputes the plan and refuses to run if anything changed since this report.',
    );
  }
  return lines.join('\n');
}

export function writeReport(dir: string, plan: Plan, content: string, result?: ExecuteResult): string {
  mkdirSync(dir, { recursive: true });
  const name = result ? `apply-${result.runId}.md` : `plan-${plan.stage}-${plan.hash}.md`;
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}
