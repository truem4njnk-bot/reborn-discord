import { STAGES, isStage, stageIndex, type Blueprint, type Stage } from '../config/blueprint/types.js';
import { kvGet, kvSet, type Db } from '../core/db.js';
import type { Logger } from '../core/logger.js';
import type { GuildApi } from './api.js';
import { backupGuild } from './backup.js';
import { executePlan, type ExecuteResult } from './executor.js';
import type { Plan } from './plan.js';
import { buildPlan } from './planner.js';
import { renderReport, writeReport } from './report.js';
import { ResourceStore } from './resources.js';

export interface BuilderDeps {
  api: GuildApi;
  db: Db;
  guildId: string;
  appId: string;
  logger: Logger;
  backupDir: string;
  reportDir: string;
  /** Blueprint override (tests and migration simulations). Defaults to the shipped BLUEPRINT. */
  blueprint?: Blueprint;
}

export const stageKey = (guildId: string) => `stage:${guildId}`;

export function currentStage(db: Db, guildId: string): Stage {
  const v = kvGet(db, stageKey(guildId));
  return v && isStage(v) ? v : 'prelaunch';
}

export function assertStageTransition(db: Db, guildId: string, target: Stage): void {
  const cur = currentStage(db, guildId);
  if (stageIndex(target) < stageIndex(cur)) {
    throw new Error(
      `Stage downgrade (${cur} → ${target}) is not supported: stages are additive. Use rollback for a specific run instead.`,
    );
  }
}

export interface PlanOptions {
  prune?: boolean;
  /** Opt-in: archive Discord's default channels (moved to the hidden archive category, never deleted). */
  archiveDefaults?: boolean;
}

export async function plan(
  deps: BuilderDeps,
  stage: Stage,
  options: boolean | PlanOptions = {},
): Promise<{ plan: Plan; reportPath: string }> {
  const { prune, archiveDefaults } = typeof options === 'boolean' ? { prune: options } : options;
  assertStageTransition(deps.db, deps.guildId, stage);
  const store = new ResourceStore(deps.db, deps.guildId);
  const p = await buildPlan({
    api: deps.api,
    guildId: deps.guildId,
    appId: deps.appId,
    stage,
    mapping: store.all(),
    prune,
    archiveDefaults,
    blueprint: deps.blueprint,
  });
  const reportPath = writeReport(deps.reportDir, p, renderReport(p));
  return { plan: p, reportPath };
}

export class PlanMismatchError extends Error {}

export async function apply(
  deps: BuilderDeps,
  stage: Stage,
  confirmHash: string,
  opts: PlanOptions & {
    allowDestructive?: boolean;
    /** Pause between changing requests (ms), e.g. to stay below Wick anti-nuke rate thresholds. */
    throttleMs?: number;
  } = {},
): Promise<{ plan: Plan; result: ExecuteResult; reportPath: string; backupPath: string }> {
  assertStageTransition(deps.db, deps.guildId, stage);
  const store = new ResourceStore(deps.db, deps.guildId);
  const p = await buildPlan({
    api: deps.api,
    guildId: deps.guildId,
    appId: deps.appId,
    stage,
    mapping: store.all(),
    prune: opts.prune,
    archiveDefaults: opts.archiveDefaults,
    blueprint: deps.blueprint,
  });
  if (p.errors.length) throw new Error(`Plan has blocking errors:\n- ${p.errors.join('\n- ')}`);
  if (p.hash !== confirmHash)
    throw new PlanMismatchError(
      `The current plan (${p.hash}) differs from the approved plan (${confirmHash}). Run "plan" again and review the new report.`,
    );
  if (p.ops.some((o) => o.destructive) && !opts.allowDestructive)
    throw new Error('Plan contains destructive operations. Re-run with --allow-destructive after review.');
  const backupPath = await backupGuild(deps.api, store, deps.backupDir, 'pre-apply');
  const result = await executePlan(p, { ...deps, store, backupPath, throttleMs: opts.throttleMs });
  if (result.status === 'succeeded') kvSet(deps.db, stageKey(deps.guildId), stage);
  const extra = [
    '## Safety',
    '',
    `- Configuration backup taken before apply: \`${backupPath}\``,
    `- Roll back this run: \`npm run builder -- rollback ${result.runId}\` (dry-run), then add \`--yes\`.`,
  ];
  const reportPath = writeReport(deps.reportDir, p, renderReport(p, result, extra), result);
  deps.db.prepare('UPDATE builder_runs SET report_path = ? WHERE id = ?').run(reportPath, result.runId);
  return { plan: p, result, reportPath, backupPath };
}

export { STAGES };
