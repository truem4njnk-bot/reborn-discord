import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startHealthServer } from '../../src/bot/core/health.js';
import { pruneBackups } from '../../src/bot/core/scheduler.js';
import { backupDb, openDb } from '../../src/core/db.js';
import { testContext } from '../helpers/ctx.js';

describe('health endpoint', () => {
  it('reports liveness and readiness without secrets', async () => {
    const ctx = testContext();
    const server = startHealthServer(ctx);
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/readyz`);
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'ok', ready: true, db: true });
    expect(JSON.stringify(body)).not.toContain(ctx.env.DISCORD_TOKEN);
    expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);
    server.close();
  });
});

describe('database backups', () => {
  it('writes consistent backups and prunes by retention', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reborn-bk-'));
    const db = openDb(join(dir, 'live.db'));
    db.prepare("INSERT INTO kv (key, value, updated_at) VALUES ('a', 'b', 1)").run();
    backupDb(db, join(dir, 'reborn-db-daily-2026-01-03.sqlite'));
    const copy = openDb(join(dir, 'reborn-db-daily-2026-01-03.sqlite'));
    expect(copy.prepare("SELECT value FROM kv WHERE key = 'a'").get()).toEqual({ value: 'b' });
    for (const d of ['2026-01-01', '2026-01-02']) writeFileSync(join(dir, `reborn-db-daily-${d}.sqlite`), '');
    expect(pruneBackups(dir, 2)).toEqual(['reborn-db-daily-2026-01-01.sqlite']);
    expect(readdirSync(dir).filter((f) => /^reborn-db-daily-.*\.sqlite$/.test(f))).toHaveLength(2);
  });
});
