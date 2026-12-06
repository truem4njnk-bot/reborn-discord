import { join } from 'node:path';
import { backupDb, openDb } from '../core/db.js';
import { pruneBackups } from '../bot/core/scheduler.js';

/** Standalone DB backup (cron/systemd timer). Only needs DATABASE_PATH and BACKUP_DIR, not the Discord token. */
const dbPath = process.env.DATABASE_PATH ?? './data/reborn.db';
const dir = process.env.BACKUP_DIR ?? './backups';
const keep = Number(process.env.DB_BACKUP_RETENTION ?? 14);
const db = openDb(dbPath);
const target = join(dir, `reborn-db-daily-${new Date().toISOString().slice(0, 10)}.sqlite`);
try {
  backupDb(db, target);
} catch (err) {
  if (!String(err).includes('output file already exists')) throw err;
}
const removed = pruneBackups(dir, keep);
db.close();
console.log(`Backup: ${target}${removed.length ? `; pruned ${removed.length}` : ''}`);
