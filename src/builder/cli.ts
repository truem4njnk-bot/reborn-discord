#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { BLUEPRINT, validateBlueprint } from '../config/blueprint/index.js';
import { STAGE_LABELS, isStage, type Stage } from '../config/blueprint/types.js';
import { openDb } from '../core/db.js';
import { loadDotEnvFile, loadEnv } from '../core/env.js';
import { logger } from '../core/logger.js';
import { RestGuildApi } from './api.js';
import { backupGuild } from './backup.js';
import { ResourceStore } from './resources.js';
import { describeRollback, listRuns, rollbackRun } from './rollback.js';
import { apply, currentStage, plan, PlanMismatchError } from './service.js';

const HELP = `REBORN Server Builder

Usage:
  npm run builder -- plan     [--stage prelaunch|launch|scale] [--prune] [--archive-defaults]
  npm run builder -- apply    --confirm <planHash> [--stage ...] [--archive-defaults] [--throttle <ms>]
                              [--prune --allow-destructive]
  npm run builder -- backup
  npm run builder -- runs
  npm run builder -- rollback <runId> [--yes]
  npm run builder -- status
  npm run builder -- validate

Safety:
  - "plan" is read-only and writes a report to REPORT_DIR. Nothing changes on Discord.
  - "apply" only runs the exact plan you approved (hash must match) and takes a backup first.
  - Existing roles/channels outside the blueprint are never modified or deleted.
  - --prune only removes objects the builder itself created that are no longer in the blueprint.
  - --archive-defaults moves Discord's default channels into the hidden archive (never deletes); pass it to both
    plan and apply.
  - --throttle <ms> pauses between changing requests (e.g. 4000 while Wick anti-nuke is active).
`;

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      stage: { type: 'string' },
      confirm: { type: 'string' },
      prune: { type: 'boolean', default: false },
      'archive-defaults': { type: 'boolean', default: false },
      throttle: { type: 'string' },
      'allow-destructive': { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command, arg] = positionals;
  if (!command || values.help) {
    console.log(HELP);
    return 0;
  }

  if (command === 'validate') {
    const errors = validateBlueprint(BLUEPRINT);
    if (errors.length) {
      console.error(`Blueprint invalid:\n- ${errors.join('\n- ')}`);
      return 1;
    }
    console.log('Blueprint valid.');
    return 0;
  }

  loadDotEnvFile();
  const env = loadEnv();
  const db = openDb(env.DATABASE_PATH);
  const api = new RestGuildApi({ token: env.DISCORD_TOKEN, guildId: env.DISCORD_GUILD_ID });
  const deps = {
    api,
    db,
    guildId: env.DISCORD_GUILD_ID,
    appId: env.DISCORD_CLIENT_ID,
    logger,
    backupDir: env.BACKUP_DIR,
    reportDir: env.REPORT_DIR,
  };
  const stageArg = values.stage;
  if (stageArg && !isStage(stageArg)) {
    console.error(`Invalid --stage "${stageArg}". Use prelaunch, launch or scale.`);
    return 2;
  }
  const stage: Stage = (stageArg as Stage | undefined) ?? currentStage(db, env.DISCORD_GUILD_ID);

  switch (command) {
    case 'status': {
      console.log(`Current stage: ${STAGE_LABELS[currentStage(db, env.DISCORD_GUILD_ID)]}`);
      const runs = listRuns(db, env.DISCORD_GUILD_ID, 5);
      for (const r of runs) console.log(`  ${r.id}  ${r.stage}  ${r.status}  plan=${r.plan_hash}`);
      return 0;
    }
    case 'plan': {
      const { plan: p, reportPath } = await plan(deps, stage, {
        prune: values.prune,
        archiveDefaults: values['archive-defaults'],
      });
      console.log(
        `Dry run for stage ${STAGE_LABELS[stage]} — ${p.ops.length} operation(s). Nothing was changed.`,
      );
      for (const op of p.ops) console.log(`  ${op.destructive ? '!!' : '·'} ${op.summary}`);
      for (const w of p.warnings) console.warn(`  warning: ${w}`);
      for (const e of p.errors) console.error(`  error: ${e}`);
      if (p.proposals.length) {
        console.log('\nProposals (not applied):');
        for (const line of p.proposals) console.log(`  - ${line}`);
      }
      console.log(`\nReport: ${reportPath}\nPlan hash: ${p.hash}`);
      if (p.ops.length && !p.errors.length)
        console.log(
          `\nAfter review, apply with:\n  npm run builder -- apply --stage ${stage} --confirm ${p.hash}`,
        );
      return p.errors.length ? 1 : 0;
    }
    case 'apply': {
      if (!values.confirm) {
        console.error(
          'apply requires --confirm <planHash> from a reviewed dry-run report. Run "plan" first.',
        );
        return 2;
      }
      const throttle = values.throttle === undefined ? 0 : Number(values.throttle);
      if (!Number.isInteger(throttle) || throttle < 0 || throttle > 60_000) {
        console.error('--throttle must be a whole number of milliseconds between 0 and 60000.');
        return 2;
      }
      try {
        const { result, reportPath, backupPath } = await apply(deps, stage, values.confirm, {
          prune: values.prune,
          archiveDefaults: values['archive-defaults'],
          allowDestructive: values['allow-destructive'],
          throttleMs: throttle,
        });
        console.log(`Backup: ${backupPath}`);
        console.log(`Run ${result.runId}: ${result.status}, ${result.applied} operation(s) applied.`);
        for (const s of result.skipped) console.warn(`  skipped optional: ${s.op.summary} (${s.error})`);
        if (result.error) console.error(`  error: ${result.error}`);
        console.log(`Report: ${reportPath}`);
        if (result.status === 'failed')
          console.log(
            [
              '',
              'The run stopped. Everything created so far is recorded and will be reused, not duplicated.',
              'To continue the build, create a fresh plan from the current server state and approve it:',
              `  npm run builder -- plan --stage ${stage}`,
              `  npm run builder -- apply --stage ${stage} --confirm <new hash>`,
              'Or undo this run:',
              `  npm run builder -- rollback ${result.runId} --yes`,
            ].join('\n'),
          );
        return result.status === 'succeeded' ? 0 : 1;
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
        return err instanceof PlanMismatchError ? 3 : 1;
      }
    }
    case 'backup': {
      const path = await backupGuild(
        api,
        new ResourceStore(db, env.DISCORD_GUILD_ID),
        env.BACKUP_DIR,
        'manual',
      );
      console.log(`Backup written: ${path}`);
      return 0;
    }
    case 'runs': {
      for (const r of listRuns(db, env.DISCORD_GUILD_ID, 20))
        console.log(`${r.id}  ${r.stage}  ${r.status}  plan=${r.plan_hash}  backup=${r.backup_path ?? '-'}`);
      return 0;
    }
    case 'rollback': {
      if (!arg) {
        console.error('Usage: rollback <runId> [--yes]');
        return 2;
      }
      const steps = describeRollback(db, arg);
      if (!steps.length) {
        console.log('Nothing to roll back for this run (unknown id or already reverted).');
        return 0;
      }
      console.log(`Rollback plan for ${arg} (reverse order):`);
      for (const s of steps) console.log(`  ${s}`);
      if (!values.yes) {
        console.log('\nDry run only. Re-run with --yes to execute.');
        return 0;
      }
      await backupGuild(api, new ResourceStore(db, env.DISCORD_GUILD_ID), env.BACKUP_DIR, 'pre-rollback');
      const res = await rollbackRun(db, api, new ResourceStore(db, env.DISCORD_GUILD_ID), arg, logger);
      console.log(`Reverted ${res.reverted} step(s).`);
      for (const f of res.failed) console.error(`  failed #${f.seq} ${f.op} ${f.key}: ${f.error}`);
      return res.failed.length ? 1 : 0;
    }
    default:
      console.error(`Unknown command "${command}".\n${HELP}`);
      return 2;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    logger.fatal({ err }, 'builder crashed');
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
