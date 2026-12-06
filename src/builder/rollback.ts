import type { Db } from '../core/db.js';
import type { Logger } from '../core/logger.js';
import type { GuildApi, RawChannel, RawRole } from './api.js';
import type { ResourceKind, ResourceRow, ResourceStore } from './resources.js';

interface JournalRow {
  seq: number;
  op: string;
  kind: string;
  key: string;
  discord_id: string | null;
  before_json: string | null;
  after_json: string | null;
}

export interface RollbackResult {
  reverted: number;
  failed: { seq: number; op: string; key: string; error: string }[];
}

export function listRuns(db: Db, guildId: string, limit = 10) {
  return db
    .prepare(
      'SELECT id, stage, plan_hash, status, started_at, finished_at, backup_path FROM builder_runs WHERE guild_id = ? ORDER BY started_at DESC LIMIT ?',
    )
    .all(guildId, limit) as {
    id: string;
    stage: string;
    plan_hash: string;
    status: string;
    started_at: number;
    finished_at: number | null;
    backup_path: string | null;
  }[];
}

/** Planned rollback steps (dry-run view). */
export function describeRollback(db: Db, runId: string): string[] {
  const rows = journalRows(db, runId);
  return rows.map((r) => {
    switch (r.op) {
      case 'role.create':
      case 'channel.create':
      case 'automod.create':
      case 'message.create':
        return `#${r.seq} delete ${r.kind} "${r.key}" created by this run (${r.discord_id})`;
      case 'resource.adopt':
        return `#${r.seq} release adoption of ${r.kind} "${r.key}" (Discord object untouched)`;
      case 'role.delete':
      case 'channel.delete':
        return `#${r.seq} recreate deleted ${r.kind} "${r.key}" from journal snapshot (new id)`;
      case 'resource.rekey':
        return `#${r.seq} restore the previous key of ${r.kind} "${r.key}" (Discord object untouched)`;
      case 'channel.archive':
        return `#${r.seq} move ${r.kind} ${r.discord_id} back and restore its permissions`;
      case 'channel.move':
        return `#${r.seq} move ${r.kind} "${r.key}" back to its previous category`;
      default:
        return `#${r.seq} restore previous state of ${r.kind} "${r.key}" (${r.op})`;
    }
  });
}

function journalRows(db: Db, runId: string): JournalRow[] {
  return db
    .prepare(
      'SELECT seq, op, kind, key, discord_id, before_json, after_json FROM builder_journal WHERE run_id = ? AND reverted = 0 ORDER BY seq DESC',
    )
    .all(runId) as unknown as JournalRow[];
}

/** Reverts a run in reverse order, step by step. Each successful step is marked so a rollback can be resumed. */
export async function rollbackRun(
  db: Db,
  api: GuildApi,
  store: ResourceStore,
  runId: string,
  logger: Logger,
): Promise<RollbackResult> {
  const rows = journalRows(db, runId);
  const failed: RollbackResult['failed'] = [];
  let reverted = 0;
  for (const r of rows) {
    const before = r.before_json ? JSON.parse(r.before_json) : null;
    const after = r.after_json ? JSON.parse(r.after_json) : null;
    try {
      switch (r.op) {
        case 'role.create':
          await api.deleteRole(r.discord_id!);
          forget(store, r.key, r.discord_id!);
          break;
        case 'channel.create':
          await api.deleteChannel(r.discord_id!);
          forget(store, r.key, r.discord_id!);
          break;
        case 'automod.create':
          await api.deleteAutoModRule(r.discord_id!);
          forget(store, r.key, r.discord_id!);
          break;
        case 'message.create':
          await api.deleteMessage(after.channel_id, r.discord_id!);
          forget(store, r.key, r.discord_id!);
          break;
        case 'role.update':
          if (before) await api.patchRole(r.discord_id!, before);
          break;
        case 'channel.update':
        case 'channel.archive':
          if (before) await api.patchChannel(r.discord_id!, before);
          break;
        case 'resource.rekey': {
          const prev = before as { from: ResourceRow | null; to: ResourceRow | null } | null;
          if (prev?.from)
            store.set(prev.from.key, prev.from.kind, prev.from.discord_id, prev.from.content_hash);
          if (prev?.to) store.set(r.key, prev.to.kind, prev.to.discord_id, prev.to.content_hash);
          else if (prev?.from?.key !== r.key) store.delete(r.key);
          break;
        }
        case 'automod.update':
          if (before) await api.patchAutoModRule(r.discord_id!, before);
          break;
        case 'guild.update':
        case 'guild.community':
          if (before) await api.patchGuild(before);
          break;
        case 'message.update':
          await api.editMessage(before.channel_id, r.discord_id!, {
            content: before.content,
            embeds: before.embeds,
            components: before.components,
          });
          if (!before.pinned && after?.pinned) await api.unpinMessage(before.channel_id, r.discord_id!);
          if (before.hash !== undefined) {
            const row = store.get(r.key);
            if (row) store.set(r.key, 'message', row.discord_id, before.hash);
          }
          break;
        case 'resource.adopt': {
          const prev = before as ResourceRow | null;
          if (prev) store.set(r.key, prev.kind, prev.discord_id, prev.content_hash);
          else store.delete(r.key);
          break;
        }
        case 'roles.reorder':
          await api.setRolePositions(
            (before as { id: string; position: number }[]).filter((p) => p.position >= 1),
          );
          break;
        case 'channel.move':
          if (before) await api.patchChannel(r.discord_id!, { parent_id: before.parent_id ?? null });
          break;
        case 'channels.reorder': {
          // Journals written before the parent_id fix may contain parent_id per entry. Restore any category change
          // one channel at a time, then send positions only (Discord allows one parent_id change per bulk request).
          const entries = before as { id: string; position: number; parent_id?: string | null }[];
          const live = new Map((await api.listChannels()).map((c) => [c.id, c]));
          for (const e of entries) {
            const ch = live.get(e.id);
            if (!ch || e.parent_id === undefined || (ch.parent_id ?? null) === (e.parent_id ?? null))
              continue;
            await api.patchChannel(e.id, { parent_id: e.parent_id ?? null });
          }
          await api.setChannelPositions(
            entries.filter((e) => live.has(e.id)).map(({ id, position }) => ({ id, position })),
          );
          break;
        }
        case 'role.delete': {
          const role = before as RawRole | null;
          if (role) {
            const created = await api.createRole({
              name: role.name,
              color: role.color,
              hoist: role.hoist,
              mentionable: role.mentionable,
              permissions: role.permissions,
            });
            store.set(r.key, 'role', created.id);
          }
          break;
        }
        case 'channel.delete': {
          const ch = before as RawChannel | null;
          if (ch) {
            const created = await api.createChannel({
              name: ch.name,
              type: ch.type,
              parent_id: ch.parent_id ?? null,
              topic: ch.topic ?? undefined,
              permission_overwrites: ch.permission_overwrites ?? [],
            });
            store.set(r.key, (r.kind as ResourceKind) === 'category' ? 'category' : 'channel', created.id);
          }
          break;
        }
        default:
          break;
      }
      db.prepare('UPDATE builder_journal SET reverted = 1 WHERE run_id = ? AND seq = ?').run(runId, r.seq);
      reverted++;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.error({ seq: r.seq, op: r.op, key: r.key, err: error }, 'rollback step failed');
      failed.push({ seq: r.seq, op: r.op, key: r.key, error });
    }
  }
  const status = failed.length ? 'rollback_partial' : 'rolled_back';
  db.prepare('UPDATE builder_runs SET status = ? WHERE id = ?').run(status, runId);
  return { reverted, failed };
}

function forget(store: ResourceStore, key: string, id: string) {
  if (store.get(key)?.discord_id === id) store.delete(key);
}
