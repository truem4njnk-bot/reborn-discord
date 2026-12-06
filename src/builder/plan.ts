import { createHash } from 'node:crypto';
import type { Stage } from '../config/blueprint/types.js';
import type { ResourceKind } from './resources.js';

export type OpType =
  | 'guild.update'
  | 'guild.community'
  | 'role.create'
  | 'role.update'
  | 'roles.reorder'
  | 'channel.create'
  | 'channel.update'
  | 'channel.move'
  | 'channels.reorder'
  | 'automod.create'
  | 'automod.update'
  | 'message.create'
  | 'message.update'
  | 'resource.adopt'
  | 'resource.rekey'
  | 'channel.archive'
  | 'role.delete'
  | 'channel.delete'
  | 'automod.delete'
  | 'message.delete';

export interface Op {
  type: OpType;
  key: string;
  kind: ResourceKind | 'guild';
  /** Existing Discord id for updates/deletes/adoptions. */
  id?: string;
  /** Desired body with unresolved {{refs}} (resolved by the executor at execution time). */
  body?: Record<string, unknown>;
  /** Field names that differ (updates). */
  changes?: string[];
  /** Human readable line for the report. */
  summary: string;
  optional?: boolean;
  destructive?: boolean;
  meta?: Record<string, unknown>;
}

export interface Plan {
  guildId: string;
  guildName: string;
  stage: Stage;
  ops: Op[];
  warnings: string[];
  errors: string[];
  unmanaged: { roles: string[]; channels: string[] };
  /** Suggestions for objects the builder does not manage (e.g. Discord's default channels). Never applied silently. */
  proposals: string[];
  hash: string;
  createdAt: string;
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value: unknown): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? value : stableStringify(value))
    .digest('hex');
}

/** The plan hash covers everything that would be sent to Discord. Approving a hash approves exactly that change set. */
export function planHash(guildId: string, stage: Stage, ops: Op[]): string {
  const material = ops.map(({ type, key, id, body, changes, meta, destructive }) => ({
    type,
    key,
    id,
    body,
    changes,
    meta,
    destructive,
  }));
  return sha256({ guildId, stage, material }).slice(0, 12);
}

export function countByType(ops: Op[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const op of ops) out[op.type] = (out[op.type] ?? 0) + 1;
  return out;
}
