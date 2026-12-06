import type { Db } from '../core/db.js';

export type ResourceKind = 'role' | 'category' | 'channel' | 'automod' | 'message';

export interface ResourceRow {
  key: string;
  kind: ResourceKind;
  discord_id: string;
  content_hash: string | null;
}

/** Maps stable blueprint keys to Discord IDs so renames in the blueprint never create duplicates. */
export class ResourceStore {
  constructor(
    private readonly db: Db,
    private readonly guildId: string,
  ) {}

  all(): Map<string, ResourceRow> {
    const rows = this.db
      .prepare('SELECT key, kind, discord_id, content_hash FROM resources WHERE guild_id = ?')
      .all(this.guildId) as unknown as ResourceRow[];
    return new Map(rows.map((r) => [r.key, r]));
  }

  get(key: string): ResourceRow | undefined {
    return this.db
      .prepare('SELECT key, kind, discord_id, content_hash FROM resources WHERE guild_id = ? AND key = ?')
      .get(this.guildId, key) as unknown as ResourceRow | undefined;
  }

  set(key: string, kind: ResourceKind, discordId: string, contentHash: string | null = null): void {
    this.db
      .prepare(
        `INSERT INTO resources (guild_id, key, kind, discord_id, content_hash, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id, key) DO UPDATE SET kind = excluded.kind, discord_id = excluded.discord_id,
         content_hash = excluded.content_hash, updated_at = excluded.updated_at`,
      )
      .run(this.guildId, key, kind, discordId, contentHash, Date.now());
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM resources WHERE guild_id = ? AND key = ?').run(this.guildId, key);
  }

  /** Channel/role id lookup used by the community bot at runtime. */
  id(key: string): string | undefined {
    return this.get(key)?.discord_id;
  }
}
