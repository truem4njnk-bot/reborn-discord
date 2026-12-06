import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * SQLite via Node's built-in `node:sqlite` (no native addon to compile, works on ARM Oracle Always Free).
 * Migrations are append-only: never edit a released migration, add a new one.
 */
export const MIGRATIONS: string[] = [
  // 1: core
  `
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS guild_config (guild_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS resources (
    guild_id TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, discord_id TEXT NOT NULL,
    content_hash TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (guild_id, key)
  );
  CREATE TABLE IF NOT EXISTS builder_runs (
    id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, stage TEXT NOT NULL, plan_hash TEXT NOT NULL,
    status TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, backup_path TEXT, report_path TEXT
  );
  CREATE TABLE IF NOT EXISTS builder_journal (
    run_id TEXT NOT NULL, seq INTEGER NOT NULL, op TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL,
    discord_id TEXT, before_json TEXT, after_json TEXT, reverted INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (run_id, seq)
  );
  `,
  // 2: community bot
  `
  CREATE TABLE IF NOT EXISTS members (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER, left_at INTEGER, verified_at INTEGER,
    rules_accepted_at INTEGER, onboarding_done_at INTEGER, invite_code TEXT, inviter_id TEXT,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS member_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
    type TEXT NOT NULL, at INTEGER NOT NULL, meta TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_member_events ON member_events (guild_id, type, at);
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT, opener_id TEXT NOT NULL,
    type TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL,
    closed_at INTEGER, closed_by TEXT, close_reason TEXT, transcript_path TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_tickets_open ON tickets (guild_id, opener_id, status);
  CREATE TABLE IF NOT EXISTS warnings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, moderator_id TEXT NOT NULL,
    reason TEXT NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER, revoked_by TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_warnings_user ON warnings (guild_id, user_id);
  CREATE TABLE IF NOT EXISTS mod_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, moderator_id TEXT NOT NULL,
    action TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, meta TEXT
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, reporter_id TEXT NOT NULL, target_id TEXT,
    message_link TEXT, reason TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL,
    handled_by TEXT, handled_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, author_id TEXT NOT NULL, title TEXT NOT NULL,
    body TEXT NOT NULL, status TEXT NOT NULL, thread_id TEXT, message_id TEXT, created_at INTEGER NOT NULL,
    staff_note TEXT
  );
  CREATE TABLE IF NOT EXISTS votes (
    kind TEXT NOT NULL, item_id INTEGER NOT NULL, user_id TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (kind, item_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS ama_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, title TEXT NOT NULL, host_id TEXT NOT NULL,
    starts_at INTEGER NOT NULL, status TEXT NOT NULL, event_id TEXT, thread_id TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ama_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ama_id INTEGER NOT NULL, author_id TEXT NOT NULL, question TEXT NOT NULL,
    status TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, author_id TEXT NOT NULL, type TEXT NOT NULL,
    category TEXT NOT NULL, title TEXT NOT NULL, data_json TEXT NOT NULL, thread_id TEXT,
    status TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reputation (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, points INTEGER NOT NULL DEFAULT 0,
    last_award_at INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL DEFAULT '', day_points INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS daily_stats (
    guild_id TEXT NOT NULL, day TEXT NOT NULL, messages INTEGER NOT NULL DEFAULT 0, joins INTEGER NOT NULL DEFAULT 0,
    leaves INTEGER NOT NULL DEFAULT 0, verifications INTEGER NOT NULL DEFAULT 0, member_count INTEGER,
    PRIMARY KEY (guild_id, day)
  );
  CREATE TABLE IF NOT EXISTS user_activity (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, day TEXT NOT NULL, messages INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id, day)
  );
  `,
  // 3: growth & external bots
  `
  CREATE TABLE IF NOT EXISTS bumps (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT, channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL UNIQUE, bumped_at INTEGER NOT NULL, reminder_due_at INTEGER NOT NULL,
    reminded_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS invites (
    guild_id TEXT NOT NULL, code TEXT NOT NULL, inviter_id TEXT, channel_id TEXT, uses INTEGER NOT NULL DEFAULT 0,
    max_uses INTEGER, created_at INTEGER, label TEXT, deleted_at INTEGER, PRIMARY KEY (guild_id, code)
  );
  CREATE TABLE IF NOT EXISTS milestones (
    guild_id TEXT NOT NULL, kind TEXT NOT NULL, value INTEGER NOT NULL, reached_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, kind, value)
  );
  CREATE TABLE IF NOT EXISTS external_bots (
    guild_id TEXT NOT NULL, bot_key TEXT NOT NULL, user_id TEXT NOT NULL, present INTEGER NOT NULL,
    status TEXT, last_seen_at INTEGER, last_change_at INTEGER, PRIMARY KEY (guild_id, bot_key)
  );
  CREATE TABLE IF NOT EXISTS scheduled_jobs (
    id TEXT PRIMARY KEY, last_run_at INTEGER NOT NULL
  );
  `,
];

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)',
  );
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null };
  const current = row.v ?? 0;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]!);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(i + 1, Date.now());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Online, consistent backup using VACUUM INTO (safe while the bot is running). */
export function backupDb(db: Db, targetPath: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  db.prepare('VACUUM INTO ?').run(targetPath);
}

export function kvGet(db: Db, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function kvSet(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).run(key, value, Date.now());
}

export function dayKey(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}
