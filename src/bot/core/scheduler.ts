import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { backupDb } from '../../core/db.js';
import type { BotContext } from './context.js';
import type { BotModule } from './registry.js';

export interface Job {
  id: string;
  everyMs: number;
  run(ctx: BotContext): Promise<void>;
}

/** Daily consistent SQLite backup with retention (VACUUM INTO is safe while the bot runs). */
export const dbBackupJob: Job = {
  id: 'db-backup',
  everyMs: 24 * 60 * 60_000,
  async run(ctx) {
    const ts = new Date().toISOString().slice(0, 10);
    const path = join(ctx.env.BACKUP_DIR, `reborn-db-daily-${ts}.sqlite`);
    try {
      statSync(path);
      return;
    } catch {
      /* not yet taken today */
    }
    backupDb(ctx.db, path);
    pruneBackups(ctx.env.BACKUP_DIR, ctx.env.DB_BACKUP_RETENTION);
    ctx.logger.info({ path }, 'daily database backup written');
  },
};

export function pruneBackups(dir: string, keep: number): string[] {
  const files = readdirSync(dir)
    .filter((f) => /^reborn-db-daily-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f))
    .sort()
    .reverse();
  const removed = files.slice(keep);
  for (const f of removed) unlinkSync(join(dir, f));
  return removed;
}

export class Scheduler {
  private timers: NodeJS.Timeout[] = [];
  private running = new Set<string>();

  constructor(
    private readonly ctx: BotContext,
    private readonly jobs: Job[],
  ) {}

  static fromModules(ctx: BotContext, modules: BotModule[]): Scheduler {
    return new Scheduler(ctx, [...modules.flatMap((m) => m.jobs ?? []), dbBackupJob]);
  }

  start(): void {
    for (const job of this.jobs) {
      const jitter = Math.floor(Math.random() * Math.min(30_000, job.everyMs / 4));
      const first = setTimeout(() => void this.tick(job), 5_000 + jitter);
      const every = setInterval(() => void this.tick(job), job.everyMs);
      this.timers.push(first, every);
    }
  }

  stop(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  async tick(job: Job): Promise<void> {
    if (this.running.has(job.id) || !this.ctx.client.isReady()) return;
    this.running.add(job.id);
    try {
      await job.run(this.ctx);
      this.ctx.db
        .prepare('INSERT OR REPLACE INTO scheduled_jobs (id, last_run_at) VALUES (?, ?)')
        .run(`job:${job.id}`, Date.now());
    } catch (err) {
      this.ctx.metrics.errors++;
      this.ctx.logger.error({ err, job: job.id }, 'scheduled job failed');
    } finally {
      this.running.delete(job.id);
    }
  }
}
