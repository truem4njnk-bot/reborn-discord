import { randomUUID } from 'node:crypto';
import { BLUEPRINT, blueprintForStage } from '../config/blueprint/index.js';
import type { Blueprint } from '../config/blueprint/types.js';
import type { Db } from '../core/db.js';
import type { Logger } from '../core/logger.js';
import type { ChannelPosition, GuildApi, RawChannel, RawRole } from './api.js';
import { mergeTags, messageBody, resolveRefs, type RefResolver } from './desired.js';
import {
  checkChannelChange,
  MISSING_PERMISSIONS_HELP,
  type BotIdentity,
  type RawOverwrite,
} from './permissionCheck.js';
import type { Op, Plan } from './plan.js';
import { sha256 } from './plan.js';
import { mentionResolver, sortGroup } from './planner.js';
import type { ResourceKind, ResourceStore } from './resources.js';

export interface ExecuteContext {
  api: GuildApi;
  db: Db;
  store: ResourceStore;
  guildId: string;
  appId: string;
  logger: Logger;
  backupPath?: string;
  blueprint?: Blueprint;
  /** Pause (ms) before every operation that changes Discord, to stay below third-party anti-nuke thresholds. */
  throttleMs?: number;
  /** Tests only: send changes without the local permission check, to reproduce how Discord itself answers. */
  skipPermissionPreflight?: boolean;
  onProgress?: (done: number, total: number, op: Op) => void;
}

export interface ExecuteResult {
  runId: string;
  status: 'succeeded' | 'failed';
  applied: number;
  skipped: { op: Op; error: string }[];
  error?: string;
}

class Journal {
  private seq = 0;
  constructor(
    private readonly db: Db,
    readonly runId: string,
  ) {}
  record(op: Op, discordId: string | undefined, before: unknown, after: unknown): void {
    this.db
      .prepare(
        'INSERT INTO builder_journal (run_id, seq, op, kind, key, discord_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        this.runId,
        ++this.seq,
        op.type,
        op.kind,
        op.key,
        discordId ?? null,
        before === undefined ? null : JSON.stringify(before),
        after === undefined ? null : JSON.stringify(after),
      );
  }
}

const pick = (obj: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, obj[k] ?? null]));

export async function executePlan(plan: Plan, ctx: ExecuteContext): Promise<ExecuteResult> {
  const { api, db, store, guildId, appId, logger } = ctx;
  const bp = blueprintForStage(plan.stage, ctx.blueprint ?? BLUEPRINT);
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  db.prepare(
    'INSERT INTO builder_runs (id, guild_id, stage, plan_hash, status, started_at, backup_path) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(runId, guildId, plan.stage, plan.hash, 'running', Date.now(), ctx.backupPath ?? null);
  const journal = new Journal(db, runId);

  let roles: RawRole[] = await api.listRoles();
  let channels: RawChannel[] = await api.listChannels();
  const botRole = roles.find((r) => r.managed && r.tags?.bot_id === appId);
  const botMember = await api.getMember(appId).catch(() => null);
  const kindOf = (op: Op): ResourceKind => op.kind as ResourceKind;

  const resolver: RefResolver = (kind, key) => {
    if (kind === 'everyone') return guildId;
    if (kind === 'role' && key === 'bot') return botRole?.id;
    return store.id(key);
  };

  const skipped: ExecuteResult['skipped'] = [];
  let applied = 0;
  const total = plan.ops.length;

  const changesDiscord = (op: Op) => op.type !== 'resource.adopt' && op.type !== 'resource.rekey';
  let first = true;
  for (const op of plan.ops) {
    try {
      if (ctx.throttleMs && changesDiscord(op)) {
        if (!first) await new Promise((r) => setTimeout(r, ctx.throttleMs));
        first = false;
      }
      await applyOp(op);
      applied++;
      ctx.onProgress?.(applied + skipped.length, total, op);
    } catch (err) {
      let message = err instanceof Error ? err.message : String(err);
      if (/Missing Permissions|50013/.test(message) && !message.includes(MISSING_PERMISSIONS_HELP))
        message = `${message}. ${MISSING_PERMISSIONS_HELP}`;
      if (op.optional) {
        logger.warn({ op: op.type, key: op.key, err: message }, 'optional operation failed, continuing');
        skipped.push({ op, error: message });
        continue;
      }
      logger.error({ op: op.type, key: op.key, err: message }, 'operation failed, stopping run');
      db.prepare('UPDATE builder_runs SET status = ?, finished_at = ? WHERE id = ?').run(
        'failed',
        Date.now(),
        runId,
      );
      return { runId, status: 'failed', applied, skipped, error: `${op.summary}: ${message}` };
    }
  }
  db.prepare('UPDATE builder_runs SET status = ?, finished_at = ? WHERE id = ?').run(
    'succeeded',
    Date.now(),
    runId,
  );
  return { runId, status: 'succeeded', applied, skipped };

  /**
   * Moves one channel to another category with a single PATCH /channels/{id}. Sends parent_id only when it actually
   * differs from the live value, and journals the previous parent so rollback can restore it.
   */
  async function moveChannel(op: Op, key: string, id: string, parentId: string | null): Promise<void> {
    const live = channels.find((c) => c.id === id) ?? (await api.listChannels()).find((c) => c.id === id);
    if (!live) throw new Error(`channel ${key} (${id}) no longer exists`);
    if ((live.parent_id ?? null) === parentId) return;
    assertPermitted(op, { id });
    const updated = await api.patchChannel(id, { parent_id: parentId });
    channels = channels.some((c) => c.id === id)
      ? channels.map((c) => (c.id === id ? updated : c))
      : [...channels, updated];
    journal.record(
      { ...op, type: 'channel.move', key, kind: 'channel' },
      id,
      { parent_id: live.parent_id ?? null },
      { parent_id: parentId },
    );
  }

  /**
   * Re-checks, against the live state at this exact moment, that Discord will accept the change (see
   * permissionCheck.ts). Throws a precise error instead of letting Discord answer with a bare "Missing Permissions".
   */
  function assertPermitted(op: Op, change: { id?: string; parentId?: string | null; next?: unknown }): void {
    if (!botMember || ctx.skipPermissionPreflight) return;
    const bot: BotIdentity = {
      everyoneId: guildId,
      userId: appId,
      roleIds: botMember.roles,
      rolePermissions: new Map(roles.map((r) => [r.id, BigInt(r.permissions)])),
    };
    const current = change.id ? channels.find((c) => c.id === change.id) : undefined;
    const parentId = change.parentId !== undefined ? change.parentId : (current?.parent_id ?? null);
    const parent = op.kind === 'category' || !parentId ? undefined : channels.find((c) => c.id === parentId);
    const problems = checkChannelChange(bot, {
      current: change.id ? (current?.permission_overwrites ?? []) : null,
      next: change.next as RawOverwrite[] | undefined,
      parent: parent?.permission_overwrites ?? null,
      parentName: parent?.name,
    });
    if (problems.length)
      throw new Error(
        `Missing Permissions (checked before sending, nothing was changed): ${problems.map((p) => p.message).join('; ')}`,
      );
  }

  async function applyOp(op: Op): Promise<void> {
    const body = op.body ? resolveRefs(op.body, resolver) : undefined;
    if (body && JSON.stringify(body).includes('<pending:'))
      throw new Error(
        `unresolved reference in ${op.key}: ${JSON.stringify(body).match(/<pending:[^>]+>/)?.[0]}`,
      );

    switch (op.type) {
      case 'guild.update':
      case 'guild.community': {
        const current = (await api.getGuild()) as unknown as Record<string, unknown>;
        const before = pick(current, Object.keys(body!));
        const after = await api.patchGuild(body!);
        journal.record(
          op,
          guildId,
          before,
          pick(after as unknown as Record<string, unknown>, Object.keys(body!)),
        );
        return;
      }
      case 'role.create': {
        const role = await api.createRole(body!);
        roles.push(role);
        store.set(op.key, 'role', role.id);
        journal.record(op, role.id, null, role);
        return;
      }
      case 'role.update': {
        const current = roles.find((r) => r.id === op.id);
        const keys = op.changes ?? Object.keys(body!);
        const patch = pick(body!, keys);
        const before = current ? pick(current as unknown as Record<string, unknown>, keys) : null;
        const updated = await api.patchRole(op.id!, patch);
        roles = roles.map((r) => (r.id === updated.id ? updated : r));
        journal.record(op, op.id, before, patch);
        return;
      }
      case 'resource.adopt': {
        const previous = store.get(op.key) ?? null;
        store.set(op.key, kindOf(op), op.id!, previous?.content_hash ?? null);
        journal.record(op, op.id, previous, { key: op.key, discord_id: op.id });
        return;
      }
      case 'resource.rekey': {
        const from = String(op.meta?.from ?? '');
        const previousFrom = store.get(from) ?? null;
        const previousTo = store.get(op.key) ?? null;
        store.set(op.key, kindOf(op), op.id!, previousFrom?.content_hash ?? null);
        if (from && from !== op.key) store.delete(from);
        journal.record(op, op.id, { from: previousFrom, to: previousTo }, { key: op.key, discord_id: op.id });
        return;
      }
      case 'channel.archive': {
        const current = channels.find((c) => c.id === op.id) ?? null;
        if (!current) throw new Error(`channel ${op.id} no longer exists`);
        const before = pick(current as unknown as Record<string, unknown>, Object.keys(body!));
        const { parent_id: parentId, ...rest } = body!;
        // Category first (its own request), then permissions: Discord checks overwrite bits against the category the
        // channel is in, so the order matters.
        if ('parent_id' in body! && (current.parent_id ?? null) !== (parentId ?? null)) {
          assertPermitted(op, { id: op.id });
          const moved = await api.patchChannel(op.id!, { parent_id: parentId });
          channels = channels.map((c) => (c.id === moved.id ? moved : c));
        }
        if (Object.keys(rest).length) {
          assertPermitted(op, { id: op.id, next: rest.permission_overwrites });
          const updated = await api.patchChannel(op.id!, rest);
          channels = channels.map((c) => (c.id === updated.id ? updated : c));
        }
        journal.record(op, op.id, before, body);
        return;
      }
      case 'roles.reorder': {
        roles = await api.listRoles();
        const member = await api.getMember(appId);
        const botTop = Math.max(
          botRole?.position ?? 0,
          ...(member?.roles ?? []).map((id) => roles.find((r) => r.id === id)?.position ?? 0),
        );
        const order = (op.meta!.order as string[])
          .map((k) => store.id(k))
          .filter((id): id is string => Boolean(id))
          .map((id) => roles.find((r) => r.id === id))
          .filter((r): r is RawRole => Boolean(r) && r!.position < botTop);
        const ours = new Set(order.map((r) => r.id));
        const others = roles
          .filter((r) => r.id !== guildId && r.position < botTop && !ours.has(r.id))
          .sort((a, b) => b.position - a.position);
        const final = [...order, ...others];
        const positions = final
          .map((r, i) => ({ id: r.id, position: botTop - 1 - i }))
          .filter((p) => p.position >= 1);
        const before = final.map((r) => ({ id: r.id, position: r.position }));
        roles = await api.setRolePositions(positions);
        journal.record(op, undefined, before, positions);
        return;
      }
      case 'channel.create': {
        assertPermitted(op, {
          parentId: (body!.parent_id as string | undefined) ?? null,
          next: body!.permission_overwrites ?? [],
        });
        const channel = await api.createChannel(body!);
        channels.push(channel);
        store.set(op.key, op.kind === 'category' ? 'category' : 'channel', channel.id);
        journal.record(op, channel.id, null, channel);
        return;
      }
      case 'channel.update': {
        const current = channels.find((c) => c.id === op.id) ?? null;
        const keys = op.changes ?? Object.keys(body!);
        const patch = pick(body!, keys);
        if ('available_tags' in patch)
          patch.available_tags = mergeTags(
            patch.available_tags as { name: string; moderated: boolean }[],
            current?.available_tags,
          );
        const before = current ? pick(current as unknown as Record<string, unknown>, keys) : null;
        assertPermitted(op, { id: op.id, next: patch.permission_overwrites });
        const updated = await api.patchChannel(op.id!, patch);
        channels = channels.map((c) => (c.id === updated.id ? updated : c));
        journal.record(op, op.id, before, patch);
        return;
      }
      case 'channel.move': {
        await moveChannel(op, op.key, op.id!, (body!.parent_id as string | null) ?? null);
        return;
      }
      case 'channels.reorder': {
        channels = await api.listChannels();
        const meta = op.meta as { categories: string[]; channels: { key: string; category: string }[] };

        // 1. Category membership, one channel per request. Normally already done by channel.move ops; this covers
        //    a run resumed after a partial failure or a channel moved by hand between plan and apply.
        for (const ch of meta.channels) {
          const id = store.id(ch.key);
          const parent = store.id(ch.category);
          if (!id || !parent) continue;
          await moveChannel(op, ch.key, id, parent);
        }

        // 2. Positions only. Each sort bucket (categories; text-like / voice-like channels per category) is sent only
        //    when its live order differs from the blueprint, so a correct server produces no request at all.
        const byId = new Map(channels.map((c) => [c.id, c]));
        const buckets: string[][] = [
          meta.categories.map((k) => store.id(k)).filter((id): id is string => !!id),
        ];
        const perSlot = new Map<string, string[]>();
        for (const ch of meta.channels) {
          const id = store.id(ch.key);
          const parent = store.id(ch.category);
          const actual = id ? byId.get(id) : undefined;
          if (!id || !parent || !actual) continue;
          const slot = `${parent}:${sortGroup(actual.type)}`;
          perSlot.set(slot, [...(perSlot.get(slot) ?? []), id]);
        }
        buckets.push(...perSlot.values());

        const positions: ChannelPosition[] = [];
        for (const ids of buckets) {
          const live = ids
            .map((id) => byId.get(id))
            .filter((c): c is RawChannel => Boolean(c))
            .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
            .map((c) => c.id);
          if (live.join() === ids.join()) continue;
          ids.forEach((id, index) => positions.push({ id, position: index }));
        }
        if (!positions.length) return;
        const before = positions.map((p) => ({ id: p.id, position: byId.get(p.id)?.position ?? 0 }));
        await api.setChannelPositions(positions);
        channels = await api.listChannels();
        journal.record(op, undefined, before, positions);
        return;
      }
      case 'automod.create': {
        const rule = await api.createAutoModRule(body!);
        store.set(op.key, 'automod', rule.id);
        journal.record(op, rule.id, null, rule);
        return;
      }
      case 'automod.update': {
        const current = (await api.listAutoModRules()).find((r) => r.id === op.id);
        const before = current
          ? pick(current as unknown as Record<string, unknown>, Object.keys(body!))
          : null;
        await api.patchAutoModRule(op.id!, body!);
        journal.record(op, op.id, before, body);
        return;
      }
      case 'message.create':
      case 'message.update': {
        const meta = op.meta as { channel: string; pin: boolean };
        const channelId = store.id(meta.channel);
        if (!channelId) throw new Error(`channel ${meta.channel} does not exist`);
        const spec = bp.messages.find((m) => m.key === op.key);
        if (!spec) throw new Error(`unknown message ${op.key}`);
        const roleIds = new Map<string, string>();
        const channelIds = new Map<string, string>();
        for (const [k, row] of store.all()) {
          if (row.kind === 'role') roleIds.set(k, row.discord_id);
          if (row.kind === 'channel' || row.kind === 'category') channelIds.set(k, row.discord_id);
        }
        const msgBody = messageBody(spec.build(mentionResolver(plan.stage, roleIds, channelIds, bp)));
        const hash = sha256(msgBody);
        if (op.type === 'message.create') {
          const msg = await api.createMessage(channelId, msgBody);
          if (meta.pin) await api.pinMessage(channelId, msg.id);
          store.set(op.key, 'message', msg.id, hash);
          journal.record(op, msg.id, null, { channel_id: channelId, pinned: meta.pin });
        } else {
          const existing = await api.getMessage(channelId, op.id!);
          if (!existing) throw new Error(`message ${op.id} disappeared`);
          const before = {
            channel_id: channelId,
            content: existing.content,
            embeds: existing.embeds,
            components: existing.components ?? [],
            pinned: existing.pinned,
            hash: store.get(op.key)?.content_hash ?? null,
          };
          await api.editMessage(channelId, op.id!, msgBody);
          if (meta.pin && !existing.pinned) await api.pinMessage(channelId, op.id!);
          store.set(op.key, 'message', op.id!, hash);
          journal.record(op, op.id, before, { channel_id: channelId, pinned: meta.pin });
        }
        return;
      }
      case 'role.delete': {
        const current = roles.find((r) => r.id === op.id) ?? null;
        await api.deleteRole(op.id!);
        store.delete(op.key);
        journal.record(op, op.id, current, null);
        return;
      }
      case 'channel.delete': {
        const current = channels.find((c) => c.id === op.id) ?? null;
        await api.deleteChannel(op.id!);
        store.delete(op.key);
        journal.record(op, op.id, current, null);
        return;
      }
      case 'automod.delete': {
        const current = (await api.listAutoModRules()).find((r) => r.id === op.id) ?? null;
        await api.deleteAutoModRule(op.id!);
        store.delete(op.key);
        journal.record(op, op.id, current, null);
        return;
      }
      case 'message.delete': {
        // Messages are only pruned when their channel is known; otherwise just forget the mapping.
        store.delete(op.key);
        journal.record(op, op.id, null, null);
        return;
      }
    }
  }
}
