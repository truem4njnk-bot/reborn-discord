import { blueprintForStage, validateBlueprint } from '../config/blueprint/index.js';
import type { Blueprint, MentionResolver, Stage } from '../config/blueprint/types.js';
import { permBits } from '../core/permissions.js';
import type { GuildApi, RawAutoModRule, RawChannel, RawMessage, RawRole } from './api.js';
import {
  CHANNEL_TYPE,
  desiredAutoMod,
  desiredCategory,
  desiredChannel,
  desiredRole,
  FORUM_REQUIRE_TAG,
  messageBody,
  resolveRefs,
  type RefResolver,
} from './desired.js';
import { autoModLimitErrors, LIMITS, messageLimitErrors } from './limits.js';
import {
  checkChannelChange,
  MISSING_PERMISSIONS_HELP,
  type BotIdentity,
  type RawOverwrite,
} from './permissionCheck.js';
import { planHash, sha256, type Op, type Plan } from './plan.js';
import type { ResourceRow } from './resources.js';

export interface PlanContext {
  api: GuildApi;
  guildId: string;
  /** Application (bot user) id: identifies the bot's managed role and messages authored by the bot. */
  appId: string;
  stage: Stage;
  mapping: Map<string, ResourceRow>;
  prune?: boolean;
  /** Opt-in: move Discord's default channels (left from server creation) into the hidden archive category. */
  archiveDefaults?: boolean;
  blueprint?: Blueprint;
}

/** Names Discord gives the channels of a new server (English and Polish clients). Matched case-insensitively. */
export const DISCORD_DEFAULT_CATEGORY_NAMES = [
  'text channels',
  'voice channels',
  'kanały tekstowe',
  'kanały głosowe',
];
export const DISCORD_DEFAULT_CHANNEL_NAMES = ['general', 'ogólny', 'ogólne'];

/** Permissions the builder needs on its own role to apply the full blueprint (Discord forbids granting what you lack). */
export function builderRequiredPerms(bp: Blueprint) {
  const set = new Set<string>([
    'ManageGuild',
    'ManageRoles',
    'ManageChannels',
    'ViewChannel',
    'SendMessages',
    'EmbedLinks',
    'ReadMessageHistory',
    'PinMessages',
    'ManageMessages',
  ]);
  for (const r of bp.roles) r.permissions.forEach((p) => set.add(p));
  bp.everyonePermissions.forEach((p) => set.add(p));
  // Discord only lets a bot allow/deny overwrite permissions it holds itself.
  for (const o of [
    ...bp.categories.flatMap((c) => c.overwrites),
    ...bp.channels.flatMap((c) => c.overwrites ?? []),
  ]) {
    o.allow?.forEach((p) => set.add(p));
    o.deny?.forEach((p) => set.add(p));
  }
  return [...set] as Blueprint['everyonePermissions'];
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

function overwriteKey(list: { id: string; type: number; allow: string; deny: string }[] = []): string {
  return list
    .filter((o) => o.allow !== '0' || o.deny !== '0')
    .map((o) => `${o.id}:${o.type}:${o.allow}:${o.deny}`)
    .sort()
    .join('|');
}

function tagKey(tags: { name: string; moderated?: boolean }[] = []): string {
  return tags.map((t) => `${t.name}:${t.moderated ? 1 : 0}`).join('|');
}

/** Returns the fields of `desired` that differ from `actual`. */
export function diffChannel(desired: Record<string, unknown>, actual: RawChannel): string[] {
  const changes: string[] = [];
  const d = desired as Record<string, never>;
  if (d.name !== actual.name) changes.push('name');
  if (d.type !== actual.type) changes.push('type');
  if ('parent_id' in desired && (d.parent_id ?? null) !== (actual.parent_id ?? null))
    changes.push('parent_id');
  if ('topic' in desired && (d.topic ?? '') !== (actual.topic ?? '')) changes.push('topic');
  if ('nsfw' in desired && Boolean(d.nsfw) !== Boolean(actual.nsfw)) changes.push('nsfw');
  if ('rate_limit_per_user' in desired && (d.rate_limit_per_user ?? 0) !== (actual.rate_limit_per_user ?? 0))
    changes.push('rate_limit_per_user');
  if ('user_limit' in desired && (d.user_limit ?? 0) !== (actual.user_limit ?? 0)) changes.push('user_limit');
  if (overwriteKey(d.permission_overwrites) !== overwriteKey(actual.permission_overwrites))
    changes.push('permission_overwrites');
  if ('available_tags' in desired && tagKey(d.available_tags) !== tagKey(actual.available_tags))
    changes.push('available_tags');
  if ('default_forum_layout' in desired && d.default_forum_layout !== (actual.default_forum_layout ?? 0))
    changes.push('default_forum_layout');
  if ('default_sort_order' in desired && d.default_sort_order !== (actual.default_sort_order ?? 0))
    changes.push('default_sort_order');
  if (
    'flags' in desired &&
    (Number(d.flags) & FORUM_REQUIRE_TAG) !== ((actual.flags ?? 0) & FORUM_REQUIRE_TAG)
  )
    changes.push('flags');
  return changes;
}

export function diffRole(desired: Record<string, unknown>, actual: RawRole): string[] {
  const changes: string[] = [];
  if (desired.name !== actual.name) changes.push('name');
  if (desired.color !== actual.color) changes.push('color');
  if (desired.hoist !== actual.hoist) changes.push('hoist');
  if (desired.mentionable !== actual.mentionable) changes.push('mentionable');
  if (BigInt(desired.permissions as string) !== BigInt(actual.permissions)) changes.push('permissions');
  return changes;
}

function pickKeys(
  source: Record<string, unknown>,
  template: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(template)) out[k] = source[k] ?? (Array.isArray(template[k]) ? [] : undefined);
  return out;
}

export function diffAutoMod(desired: Record<string, unknown>, actual: RawAutoModRule): string[] {
  const changes: string[] = [];
  const d = desired as {
    name: string;
    event_type: number;
    trigger_metadata: Record<string, unknown>;
    actions: { type: number; metadata?: Record<string, unknown> }[];
    exempt_roles: string[];
    exempt_channels: string[];
    enabled: boolean;
  };
  if (d.name !== actual.name) changes.push('name');
  if (d.event_type !== actual.event_type) changes.push('event_type');
  if (sha256(d.trigger_metadata) !== sha256(pickKeys(actual.trigger_metadata ?? {}, d.trigger_metadata)))
    changes.push('trigger_metadata');
  const actionKey = (list: { type: number; metadata?: Record<string, unknown> }[], tpl?: typeof list) =>
    sha256(
      list.map((a, i) => ({
        type: a.type,
        metadata: pickKeys(a.metadata ?? {}, tpl?.[i]?.metadata ?? a.metadata ?? {}),
      })),
    );
  if (actionKey(d.actions) !== actionKey(actual.actions as typeof d.actions, d.actions))
    changes.push('actions');
  if ([...d.exempt_roles].sort().join() !== [...(actual.exempt_roles ?? [])].sort().join())
    changes.push('exempt_roles');
  if ([...d.exempt_channels].sort().join() !== [...(actual.exempt_channels ?? [])].sort().join())
    changes.push('exempt_channels');
  if (d.enabled !== actual.enabled) changes.push('enabled');
  return changes;
}

/** Discord sorts text-like channels before voice-like channels inside a category. */
export function sortGroup(type: number): number {
  return type === CHANNEL_TYPE.voice || type === CHANNEL_TYPE.stage ? 1 : 0;
}

/** Build a plan: read-only against Discord. Nothing is changed here. */
export async function buildPlan(ctx: PlanContext): Promise<Plan> {
  const full = ctx.blueprint ?? (await import('../config/blueprint/index.js')).BLUEPRINT;
  const errors = validateBlueprint(full);
  const bp = blueprintForStage(ctx.stage, full);
  const warnings: string[] = [];
  const ops: Op[] = [];
  const { api, guildId, appId, mapping } = ctx;

  const [guild, roles, channels, automodRules] = await Promise.all([
    api.getGuild(),
    api.listRoles(),
    api.listChannels(),
    api.listAutoModRules().catch(() => {
      warnings.push(
        'Could not read AutoMod rules (missing Manage Server permission?). AutoMod will be skipped.',
      );
      return null;
    }),
  ]);

  const roleIds = new Map<string, string>();
  const channelIds = new Map<string, string>();
  const claimedRoles = new Set<string>();
  const claimedChannels = new Set<string>();
  const resolver: RefResolver = (kind, key) =>
    kind === 'everyone' ? guildId : kind === 'role' ? roleIds.get(key) : channelIds.get(key);

  // ── Bot role & hierarchy ──────────────────────────────────────────────────────────────────────────────────────
  const botRole = roles.find((r) => r.managed && r.tags?.bot_id === appId);
  if (!botRole) {
    errors.push(
      'The bot is not in this guild or its managed role is missing. Invite the bot first (npm run invite-urls).',
    );
  } else {
    roleIds.set('bot', botRole.id);
    claimedRoles.add(botRole.id);
  }
  const member = await api.getMember(appId);
  const botTop = Math.max(
    botRole?.position ?? 0,
    ...(member?.roles ?? []).map((id) => roles.find((r) => r.id === id)?.position ?? 0),
  );
  const botPerms = (member?.roles ?? [])
    .map((id) => roles.find((r) => r.id === id))
    .concat(roles.find((r) => r.id === guildId))
    .reduce((acc, r) => acc | (r ? BigInt(r.permissions) : 0n), 0n);
  const requiredBits = permBits(builderRequiredPerms(bp));
  const administrator = 1n << 3n;
  if (member && (botPerms & administrator) === 0n && (botPerms & requiredBits) !== requiredBits) {
    const missing = builderRequiredPerms(bp).filter((p) => (botPerms & permBits([p])) === 0n);
    errors.push(
      `Bot role is missing permissions required to build: ${missing.join(', ')}. Use the build-phase invite URL (npm run invite-urls).`,
    );
  }

  // ── Guild base settings (must precede Community enablement) ────────────────────────────────────────────────────
  const g = bp.guild;
  const base: Record<string, unknown> = {};
  if (guild.verification_level < g.verificationLevel) base.verification_level = g.verificationLevel;
  if (guild.explicit_content_filter !== g.explicitContentFilter)
    base.explicit_content_filter = g.explicitContentFilter;
  if (guild.default_message_notifications !== g.defaultMessageNotifications)
    base.default_message_notifications = g.defaultMessageNotifications;
  if (Object.keys(base).length) {
    ops.push({
      type: 'guild.update',
      key: 'guild_base',
      kind: 'guild',
      body: base,
      changes: Object.keys(base),
      summary: `Guild safety settings: ${Object.keys(base).join(', ')}`,
    });
  }

  // ── @everyone baseline ─────────────────────────────────────────────────────────────────────────────────────────
  const everyone = roles.find((r) => r.id === guildId);
  const everyoneBits = permBits(bp.everyonePermissions).toString();
  if (everyone && BigInt(everyone.permissions) !== BigInt(everyoneBits)) {
    ops.push({
      type: 'role.update',
      key: 'everyone',
      kind: 'role',
      id: guildId,
      body: { permissions: everyoneBits },
      changes: ['permissions'],
      summary: '@everyone: apply least-privilege baseline permissions',
    });
  }

  // ── Roles ──────────────────────────────────────────────────────────────────────────────────────────────────────
  let rolesCreated = false;
  for (const spec of bp.roles) {
    if (spec.managed) continue;
    const mapped = mapping.get(spec.key);
    let actual = mapped ? roles.find((r) => r.id === mapped.discord_id) : undefined;
    if (mapped && !actual)
      warnings.push(`Role "${spec.name}" was deleted outside the builder; it will be recreated.`);
    let adopted = false;
    if (!actual) {
      actual = roles.find(
        (r) => !r.managed && r.id !== guildId && !claimedRoles.has(r.id) && norm(r.name) === norm(spec.name),
      );
      adopted = Boolean(actual);
    }
    const body = desiredRole(spec);
    if (!actual) {
      rolesCreated = true;
      ops.push({
        type: 'role.create',
        key: spec.key,
        kind: 'role',
        body,
        summary: `Create role "${spec.name}"`,
      });
      continue;
    }
    claimedRoles.add(actual.id);
    roleIds.set(spec.key, actual.id);
    if (adopted)
      ops.push({
        type: 'resource.adopt',
        key: spec.key,
        kind: 'role',
        id: actual.id,
        summary: `Adopt existing role "${actual.name}"`,
      });
    if (actual.position >= botTop) {
      warnings.push(
        `Role "${actual.name}" is above the bot's highest role and cannot be managed. This is expected after hardening; otherwise move the REBORN Bot role up.`,
      );
      continue;
    }
    const changes = diffRole(body, actual);
    if (changes.length)
      ops.push({
        type: 'role.update',
        key: spec.key,
        kind: 'role',
        id: actual.id,
        body,
        changes,
        summary: `Update role "${spec.name}": ${changes.join(', ')}`,
      });
  }

  // Desired order (top→bottom) of roles the bot can manage.
  const desiredOrder = bp.roles.filter((r) => !r.managed).map((r) => r.key);
  const manageable = desiredOrder.filter((k) => {
    const id = roleIds.get(k);
    const r = id ? roles.find((x) => x.id === id) : undefined;
    return !r || r.position < botTop;
  });
  const actualOrder = manageable
    .map((k) => roles.find((r) => r.id === roleIds.get(k)))
    .filter((r): r is RawRole => Boolean(r))
    .sort((a, b) => b.position - a.position)
    .map((r) => desiredOrder.find((k) => roleIds.get(k) === r.id)!);
  const expectedExisting = manageable.filter((k) => roleIds.has(k));
  if (rolesCreated || actualOrder.join() !== expectedExisting.join()) {
    ops.push({
      type: 'roles.reorder',
      key: 'roles_order',
      kind: 'role',
      meta: { order: manageable },
      summary: `Order roles beneath REBORN Bot: ${manageable.join(' > ')}`,
    });
  }

  // ── Categories & channels ──────────────────────────────────────────────────────────────────────────────────────
  const communityNow = guild.features.includes('COMMUNITY');
  const communityTarget = communityNow || g.community.enable;
  /**
   * Finds the live object for a blueprint entry: by stored id (current key, then former keys), then, unless the entry
   * is archived, by name. Returns the key whose mapping matched so a re-key can be planned.
   */
  const findChannel = (
    spec: { key: string; name: string; formerKeys?: string[]; archived?: boolean },
    types: number[],
    parentKey?: string,
  ): { actual: RawChannel; viaKey: string | null } | undefined => {
    for (const k of [spec.key, ...(spec.formerKeys ?? [])]) {
      const mapped = mapping.get(k);
      const byId = mapped
        ? channels.find((c) => c.id === mapped.discord_id && !claimedChannels.has(c.id))
        : undefined;
      if (byId) return { actual: byId, viaKey: k };
    }
    if (spec.archived) return undefined;
    const candidates = channels.filter(
      (c) => !claimedChannels.has(c.id) && types.includes(c.type) && norm(c.name) === norm(spec.name),
    );
    if (parentKey) {
      const parentId = channelIds.get(parentKey);
      const inParent = candidates.find((c) => (c.parent_id ?? null) === (parentId ?? null));
      if (inParent) return { actual: inParent, viaKey: null };
    }
    return candidates[0] ? { actual: candidates[0], viaKey: null } : undefined;
  };

  /** Records the mapping for a found object: re-key from a former key, adopt by name, or nothing if already mapped. */
  const claim = (
    spec: { key: string; name: string },
    kind: 'category' | 'channel',
    found: { actual: RawChannel; viaKey: string | null },
  ) => {
    const { actual, viaKey } = found;
    claimedChannels.add(actual.id);
    channelIds.set(spec.key, actual.id);
    if (viaKey && viaKey !== spec.key) {
      ops.push({
        type: 'resource.rekey',
        key: spec.key,
        kind,
        id: actual.id,
        meta: { from: viaKey },
        summary: `Reuse ${kind} ${actual.name} for "${spec.key}" (was "${viaKey}"; same Discord id, history kept)`,
      });
    } else if (!viaKey) {
      ops.push({
        type: 'resource.adopt',
        key: spec.key,
        kind,
        id: actual.id,
        summary: `Adopt existing ${kind} ${actual.name}`,
      });
    }
  };

  /**
   * Overwrites the blueprint does not manage (roles it does not know, such as an anti-nuke quarantine role, and
   * member overwrites other than the bot's own) are carried over unchanged instead of being wiped by the full
   * permission_overwrites rewrite. Mutates and returns the body.
   */
  const preservedOn: string[] = [];
  const keepForeignOverwrites = (body: Record<string, unknown>, actual: RawChannel, label: string) => {
    const managed = new Set<string>([guildId, ...roleIds.values()]);
    const foreign = (actual.permission_overwrites ?? []).filter((o) =>
      o.type === 0 ? !managed.has(o.id) : o.id !== appId,
    );
    if (!foreign.length) return body;
    preservedOn.push(`${label} (${foreign.length})`);
    body.permission_overwrites = [
      ...(body.permission_overwrites as unknown[]),
      ...foreign.map((o) => ({ id: o.id, type: o.type, allow: String(o.allow), deny: String(o.deny) })),
    ];
    return body;
  };

  const archivedSkipped: string[] = [];
  for (const spec of bp.categories) {
    const found = findChannel(spec, [CHANNEL_TYPE.category]);
    const body = found
      ? keepForeignOverwrites(desiredCategory(spec), found.actual, spec.name)
      : desiredCategory(spec);
    if (!found) {
      if (spec.archived) {
        archivedSkipped.push(spec.name);
        continue;
      }
      if (mapping.has(spec.key))
        warnings.push(`Category "${spec.name}" was deleted outside the builder; recreating.`);
      ops.push({
        type: 'channel.create',
        key: spec.key,
        kind: 'category',
        body,
        summary: `Create category ${spec.name}`,
      });
      continue;
    }
    claim(spec, 'category', found);
    const actual = found.actual;
    const changes = diffChannel(resolveRefs(body, resolver), actual);
    if (changes.length)
      ops.push({
        type: 'channel.update',
        key: spec.key,
        kind: 'category',
        id: actual.id,
        body,
        changes,
        summary: `${changes.includes('name') ? `Rename category ${actual.name} → ${spec.name}` : `Update category ${spec.name}`}: ${changes.join(', ')}`,
      });
  }

  const needsCommunity = (kind: string) => kind === 'announcement' || kind === 'stage';
  const deferred: Op[] = [];
  for (const spec of bp.channels) {
    if (needsCommunity(spec.kind) && !communityTarget) {
      if (spec.kind === 'stage') {
        warnings.push(`Skipping stage channel "${spec.name}": requires Community.`);
        continue;
      }
    }
    const desiredType = CHANNEL_TYPE[spec.kind];
    const compatible =
      spec.kind === 'announcement' || spec.kind === 'text'
        ? [CHANNEL_TYPE.text, CHANNEL_TYPE.announcement]
        : [desiredType];
    const found = findChannel(spec, compatible, spec.category);
    const body = found
      ? keepForeignOverwrites(desiredChannel(spec, bp, communityTarget), found.actual, spec.name)
      : desiredChannel(spec, bp, communityTarget);
    const target = needsCommunity(spec.kind) && !communityNow ? deferred : ops;
    const label = spec.kind === 'voice' || spec.kind === 'stage' ? spec.name : `#${spec.name}`;
    if (!found) {
      if (spec.archived) {
        archivedSkipped.push(spec.name);
        continue;
      }
      if (mapping.has(spec.key))
        warnings.push(`Channel "${spec.name}" was deleted outside the builder; recreating.`);
      target.push({
        type: 'channel.create',
        key: spec.key,
        kind: 'channel',
        body,
        summary: `Create ${spec.kind} channel ${label}`,
      });
      continue;
    }
    const actual = found.actual;
    if (!compatible.includes(actual.type)) {
      errors.push(
        `${spec.key}: the existing channel ${actual.name} has a different type (${actual.type}) than the blueprint (${spec.kind}). Discord cannot convert it; keep the old key or create a new channel.`,
      );
      continue;
    }
    claim(spec, 'channel', found);
    const allChanges = diffChannel(resolveRefs(body, resolver), actual);
    // A category change is its own operation (one PATCH /channels/{id} per channel). It is never mixed into the bulk
    // position update, which Discord limits to one parent_id change per request.
    if (allChanges.includes('parent_id'))
      target.push({
        type: 'channel.move',
        key: spec.key,
        kind: 'channel',
        id: actual.id,
        body: { parent_id: body.parent_id },
        changes: ['parent_id'],
        summary: `Move ${label} to category ${bp.categories.find((c) => c.key === spec.category)?.name ?? spec.category}`,
      });
    const changes = allChanges.filter((c) => c !== 'parent_id');
    if (changes.length)
      target.push({
        type: 'channel.update',
        key: spec.key,
        kind: 'channel',
        id: actual.id,
        body,
        changes,
        summary: `${changes.includes('name') ? `Rename ${actual.name} → ${spec.name}` : `Update ${label}`}: ${changes.join(', ')}`,
      });
  }
  if (archivedSkipped.length)
    warnings.push(
      `Archived blueprint entries not present on this server (never created): ${archivedSkipped.join(', ')}`,
    );

  // Discord limits checked before anything is sent.
  for (const cat of bp.categories) {
    const count = bp.channels.filter((c) => c.category === cat.key).length;
    if (count > LIMITS.channel.perCategory)
      errors.push(
        `${cat.key}: ${count} channels (Discord allows ${LIMITS.channel.perCategory} per category)`,
      );
  }
  for (const spec of [...bp.categories, ...bp.channels]) {
    if (spec.name.length > LIMITS.channel.name) errors.push(`${spec.key}: name too long`);
  }

  // ── Community ─────────────────────────────────────────────────────────────────────────────────────────────────
  if (g.community.enable && !communityNow) {
    ops.push({
      type: 'guild.community',
      key: 'guild_community',
      kind: 'guild',
      body: {
        features: [...new Set([...guild.features, 'COMMUNITY'])],
        rules_channel_id: `{{channel:${g.community.rulesChannel}}}`,
        public_updates_channel_id: `{{channel:${g.community.publicUpdatesChannel}}}`,
      },
      summary: 'Enable Community Server (rules + community updates channels)',
    });
  }
  ops.push(...deferred);

  // ── Guild details (needs channels) ─────────────────────────────────────────────────────────────────────────────
  const details: Record<string, unknown> = {
    system_channel_id: `{{channel:${g.systemChannel}}}`,
    system_channel_flags: g.systemChannelFlags,
  };
  if (communityTarget) {
    Object.assign(details, {
      description: g.description,
      preferred_locale: g.preferredLocale,
      rules_channel_id: `{{channel:${g.community.rulesChannel}}}`,
      public_updates_channel_id: `{{channel:${g.community.publicUpdatesChannel}}}`,
      safety_alerts_channel_id: `{{channel:${g.community.safetyAlertsChannel}}}`,
    });
  }
  const resolvedDetails = resolveRefs(details, resolver);
  const detailChanges = Object.keys(details).filter(
    (k) => (resolvedDetails[k] ?? null) !== ((guild as unknown as Record<string, unknown>)[k] ?? null),
  );
  if (detailChanges.length) {
    ops.push({
      type: 'guild.update',
      key: 'guild_details',
      kind: 'guild',
      body: Object.fromEntries(detailChanges.map((k) => [k, details[k]])),
      changes: detailChanges,
      summary: `Guild details: ${detailChanges.join(', ')}`,
    });
  }

  // ── Channel order ─────────────────────────────────────────────────────────────────────────────────────────────
  const created = ops.some((o) => o.type === 'channel.create');
  let orderMismatch = false;
  const pos = (key: string) => channels.find((c) => c.id === channelIds.get(key));
  const catActual = bp.categories.map((c) => pos(c.key)).filter((c): c is RawChannel => Boolean(c));
  const sortedCats = [...catActual].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
  if (sortedCats.map((c) => c.id).join() !== catActual.map((c) => c.id).join()) orderMismatch = true;
  for (const cat of bp.categories) {
    for (const group of [0, 1]) {
      const desired = bp.channels
        .filter((c) => c.category === cat.key && sortGroup(CHANNEL_TYPE[c.kind]) === group)
        .map((c) => pos(c.key))
        .filter((c): c is RawChannel => Boolean(c));
      const sorted = [...desired].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
      if (sorted.map((c) => c.id).join() !== desired.map((c) => c.id).join()) orderMismatch = true;
    }
  }
  if (created || orderMismatch) {
    ops.push({
      type: 'channels.reorder',
      key: 'channels_order',
      kind: 'channel',
      meta: {
        categories: bp.categories.map((c) => c.key),
        channels: bp.channels.map((c) => ({ key: c.key, category: c.category })),
      },
      summary: 'Order categories and channels as designed',
    });
  }

  // ── AutoMod ───────────────────────────────────────────────────────────────────────────────────────────────────
  if (automodRules) {
    const claimed = new Set<string>();
    for (const spec of bp.automod) {
      const body = desiredAutoMod(spec, 'automod_log');
      errors.push(...autoModLimitErrors(spec.key, body));
      const mapped = mapping.get(spec.key);
      let actual = mapped ? automodRules.find((r) => r.id === mapped.discord_id) : undefined;
      if (!actual) actual = automodRules.find((r) => !claimed.has(r.id) && norm(r.name) === norm(spec.name));
      if (!actual) {
        const singleton = [3, 4, 5, 6].includes(spec.triggerType);
        const occupied = singleton && automodRules.find((r) => r.trigger_type === spec.triggerType);
        if (occupied) {
          warnings.push(
            `AutoMod: existing rule "${occupied.name}" already uses the only slot for trigger type ${spec.triggerType}. Kept as is; "${spec.name}" skipped. Rename it to "${spec.name}" to let the builder manage it.`,
          );
          continue;
        }
        if (spec.triggerType === 1 && automodRules.filter((r) => r.trigger_type === 1).length >= 6) {
          warnings.push(`AutoMod: keyword rule limit (6) reached; "${spec.name}" skipped.`);
          continue;
        }
        ops.push({
          type: 'automod.create',
          key: spec.key,
          kind: 'automod',
          body,
          optional: spec.optional,
          summary: `Create AutoMod rule "${spec.name}"${spec.optional ? ' (optional)' : ''}`,
        });
        continue;
      }
      claimed.add(actual.id);
      if (actual.trigger_type !== spec.triggerType) {
        warnings.push(
          `AutoMod rule "${actual.name}" has a different trigger type; rename or delete it manually.`,
        );
        continue;
      }
      if (!mapped || mapped.discord_id !== actual.id)
        ops.push({
          type: 'resource.adopt',
          key: spec.key,
          kind: 'automod',
          id: actual.id,
          summary: `Adopt AutoMod rule "${actual.name}"`,
        });
      const changes = diffAutoMod(resolveRefs(body, resolver), actual);
      if (changes.length) {
        const { trigger_type: _t, ...patch } = body;
        ops.push({
          type: 'automod.update',
          key: spec.key,
          kind: 'automod',
          id: actual.id,
          body: patch,
          changes,
          optional: spec.optional,
          summary: `Update AutoMod rule "${spec.name}": ${changes.join(', ')}`,
        });
      }
    }
  }

  // ── Panels & pinned messages ──────────────────────────────────────────────────────────────────────────────────
  const mention = mentionResolver(ctx.stage, roleIds, channelIds, bp);
  for (const spec of bp.messages) {
    const body = messageBody(spec.build(mention));
    errors.push(...messageLimitErrors(spec.key, body as unknown as Record<string, unknown>));
    const hash = sha256(body);
    const channelId = channelIds.get(spec.channel);
    const mapped = mapping.get(spec.key);
    let existing: RawMessage | null = null;
    if (channelId && mapped) existing = await api.getMessage(channelId, mapped.discord_id);
    let adopted = false;
    if (channelId && !existing) {
      const title = (body.embeds?.[0] as { title?: string } | undefined)?.title;
      const recent = await api.listRecentMessages(channelId, 50);
      existing =
        recent.find(
          (m) => m.author.id === appId && (m.embeds[0] as { title?: string } | undefined)?.title === title,
        ) ?? null;
      adopted = Boolean(existing);
    }
    if (!existing) {
      ops.push({
        type: 'message.create',
        key: spec.key,
        kind: 'message',
        meta: { channel: spec.channel, pin: spec.pin, hash },
        summary: `Post ${spec.pin ? 'pinned ' : ''}panel "${spec.key.replace('msg_', '')}" in #${channelName(bp, spec.channel)}`,
      });
      continue;
    }
    const changed = adopted || mapped?.content_hash !== hash;
    const needsPin = spec.pin && !existing.pinned;
    if (changed || needsPin) {
      ops.push({
        type: 'message.update',
        key: spec.key,
        kind: 'message',
        id: existing.id,
        meta: { channel: spec.channel, pin: spec.pin, hash, adopted },
        changes: [...(changed ? ['content'] : []), ...(needsPin ? ['pin'] : [])],
        summary: `Update panel "${spec.key.replace('msg_', '')}" in #${channelName(bp, spec.channel)}`,
      });
    }
  }

  // ── Orphans (managed before, no longer in blueprint) ──────────────────────────────────────────────────────────
  const desiredKeys = new Set<string>([
    ...bp.roles.map((r) => r.key),
    ...bp.categories.flatMap((c) => [c.key, ...(c.formerKeys ?? [])]),
    ...bp.channels.flatMap((c) => [c.key, ...(c.formerKeys ?? [])]),
    ...bp.automod.map((a) => a.key),
    ...bp.messages.map((m) => m.key),
    // Retired keys stay in the database on purpose (e.g. old panels kept in archived channels); never pruned.
    ...(full.retired ?? []),
  ]);
  for (const [key, row] of mapping) {
    if (desiredKeys.has(key)) continue;
    if (!ctx.prune) {
      warnings.push(
        `Managed ${row.kind} "${key}" is no longer in the active blueprint. Kept. Use --prune to remove it.`,
      );
      continue;
    }
    const type = (
      {
        role: 'role.delete',
        category: 'channel.delete',
        channel: 'channel.delete',
        automod: 'automod.delete',
        message: 'message.delete',
      } as const
    )[row.kind];
    ops.push({
      type,
      key,
      kind: row.kind,
      id: row.discord_id,
      destructive: true,
      summary: `DELETE managed ${row.kind} "${key}" (prune)`,
    });
  }

  // ── Unmanaged inventory (never touched) ───────────────────────────────────────────────────────────────────────
  const unmanaged = {
    roles: roles.filter((r) => r.id !== guildId && !r.managed && !claimedRoles.has(r.id)).map((r) => r.name),
    channels: channels.filter((c) => !claimedChannels.has(c.id)).map((c) => c.name),
  };
  // ── Proposal: Discord's default channels (never changed unless --archive-defaults) ────────────────────────────
  const proposals: string[] = [];
  const archiveSpec = bp.categories.find((c) => c.key === 'cat_archive');
  const unmanagedChannels = channels.filter((c) => !claimedChannels.has(c.id));
  const defaultCats = unmanagedChannels.filter(
    (c) => c.type === CHANNEL_TYPE.category && DISCORD_DEFAULT_CATEGORY_NAMES.includes(norm(c.name)),
  );
  const defaultChans = unmanagedChannels.filter(
    (c) =>
      c.type !== CHANNEL_TYPE.category &&
      (defaultCats.some((cat) => cat.id === c.parent_id) ||
        DISCORD_DEFAULT_CHANNEL_NAMES.includes(norm(c.name))),
  );
  if (archiveSpec && (defaultCats.length || defaultChans.length)) {
    const hidden = desiredCategory(archiveSpec).permission_overwrites;
    for (const c of [...defaultChans, ...defaultCats]) {
      const isCat = c.type === CHANNEL_TYPE.category;
      const where = c.parent_id
        ? ` in "${channels.find((x) => x.id === c.parent_id)?.name ?? c.parent_id}"`
        : '';
      proposals.push(
        isCat
          ? `Discord default category "${c.name}" (${c.id}): hide it (staff-only); delete it manually once empty.`
          : `Discord default channel "${c.name}"${where} (${c.id}): move it to ${archiveSpec.name} (hidden, history kept); delete manually only after review.`,
      );
      if (!ctx.archiveDefaults) continue;
      const body: Record<string, unknown> = isCat
        ? { permission_overwrites: hidden }
        : { parent_id: '{{channel:cat_archive}}', permission_overwrites: hidden };
      const changes = diffChannel(resolveRefs({ ...body, name: c.name, type: c.type }, resolver), c);
      if (!changes.length) continue;
      ops.push({
        type: 'channel.archive',
        key: `default:${c.id}`,
        kind: isCat ? 'category' : 'channel',
        id: c.id,
        body,
        changes,
        summary: isCat
          ? `Hide Discord default category "${c.name}" (not deleted)`
          : `Archive Discord default channel "${c.name}" → ${archiveSpec.name} (hidden, not deleted)`,
      });
    }
    if (!ctx.archiveDefaults)
      proposals.push(
        'Apply these with: plan --archive-defaults, review, then apply --archive-defaults --confirm <hash>.',
      );
  }

  if (preservedOn.length)
    warnings.push(
      `Permission overwrites not managed by the blueprint are kept unchanged (e.g. anti-nuke quarantine roles): ${preservedOn.join(', ')}`,
    );

  // ── Permission preflight: what Discord would reject with 50013 "Missing Permissions" ─────────────────────────
  if (member) {
    const bot: BotIdentity = {
      everyoneId: guildId,
      userId: appId,
      roleIds: member.roles,
      rolePermissions: new Map(roles.map((r) => [r.id, BigInt(r.permissions)])),
    };
    const problems = simulatePermissions(ops, channels, bot, resolver);
    if (problems.length) {
      errors.push(...problems);
      errors.push(MISSING_PERMISSIONS_HELP);
    }
  }

  if (unmanaged.channels.length)
    warnings.push(
      `${unmanaged.channels.length} channel(s) not in the blueprint are left untouched. Review their permissions: ${unmanaged.channels.join(', ')}`,
    );

  return {
    guildId,
    guildName: guild.name,
    stage: ctx.stage,
    ops,
    warnings,
    errors,
    unmanaged,
    proposals,
    hash: planHash(guildId, ctx.stage, ops),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Walks the plan in execution order over a simulated copy of the live channels (categories are updated before the
 * channels moved into them, moves change the parent the next update is checked against) and returns one message per
 * operation Discord would reject for lack of permissions. Never contacts Discord.
 */
export function simulatePermissions(
  ops: Op[],
  live: RawChannel[],
  bot: BotIdentity,
  resolver: RefResolver,
): string[] {
  interface SimChannel {
    name: string;
    parent: string | null;
    overwrites: RawOverwrite[];
  }
  const state = new Map<string, SimChannel>(
    live.map((c) => [
      c.id,
      {
        name: c.name,
        parent: c.parent_id ?? null,
        overwrites: (c.permission_overwrites ?? []).map((o) => ({
          id: o.id,
          type: o.type,
          allow: String(o.allow),
          deny: String(o.deny),
        })),
      },
    ]),
  );
  const problems: string[] = [];
  const parentOf = (id: string | null) => (id ? state.get(id) : undefined);
  for (const op of ops) {
    if (!['channel.create', 'channel.update', 'channel.move', 'channel.archive'].includes(op.type)) continue;
    const body = op.body ? resolveRefs(op.body, resolver) : {};
    const changes = op.changes ?? Object.keys(body);
    const id = op.type === 'channel.create' ? `<pending:channel:${op.key}>` : op.id!;
    const current = op.type === 'channel.create' ? null : (state.get(id) ?? null);
    if (op.type !== 'channel.create' && !current) continue;
    const parentId =
      (op.type === 'channel.create' || op.type === 'channel.move' || op.type === 'channel.archive') &&
      'parent_id' in body
        ? ((body.parent_id as string | null) ?? null)
        : (current?.parent ?? null);
    const next =
      op.type !== 'channel.move' && changes.includes('permission_overwrites') && body.permission_overwrites
        ? (body.permission_overwrites as RawOverwrite[])
        : undefined;
    const parent = op.kind === 'category' ? undefined : parentOf(parentId);
    for (const p of checkChannelChange(bot, {
      current: current?.overwrites ?? null,
      next,
      parent: parent?.overwrites ?? null,
      parentName: parent?.name,
    }))
      problems.push(
        `${op.key}: Discord would reject "${op.summary}" with Missing Permissions: ${p.message}.`,
      );
    state.set(id, {
      name: String(body.name ?? current?.name ?? op.key),
      parent: op.kind === 'category' ? null : parentId,
      overwrites: next ?? current?.overwrites ?? [],
    });
  }
  return problems;
}

function channelName(bp: Blueprint, key: string): string {
  return bp.channels.find((c) => c.key === key)?.name ?? key;
}

export function mentionResolver(
  stage: Stage,
  roleIds: Map<string, string>,
  channelIds: Map<string, string>,
  bp: Blueprint,
): MentionResolver {
  return {
    stage,
    channel: (key) => {
      const id = channelIds.get(key);
      return id ? `<#${id}>` : `#${channelName(bp, key)}`;
    },
    role: (key) => {
      const id = roleIds.get(key);
      return id ? `<@&${id}>` : `@${bp.roles.find((r) => r.key === key)?.name ?? key}`;
    },
  };
}
