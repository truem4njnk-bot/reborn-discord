import { BRAND } from '../config/brand.js';
import type {
  AutoModSpec,
  Blueprint,
  CategorySpec,
  ChannelKind,
  ChannelSpec,
  MessagePayloadSpec,
  OverwriteSpec,
  Perm,
  RoleSpec,
} from '../config/blueprint/types.js';
import { permBits, permString } from '../core/permissions.js';
import type { MessageBody, RawForumTag } from './api.js';

/** References are resolved at execution time, so a plan can reference objects created earlier in the same run. */
export const ref = {
  role: (key: string) => `{{role:${key}}}`,
  channel: (key: string) => `{{channel:${key}}}`,
  everyone: '{{everyone}}',
};

const REF_RE = /\{\{(role|channel):([a-z0-9_]+)\}\}|\{\{everyone\}\}/g;

export type RefResolver = (kind: 'role' | 'channel' | 'everyone', key: string) => string | undefined;

/** Deep-resolves refs. Unresolvable refs become `<pending:kind:key>` (only ever visible in dry-run reports). */
export function resolveRefs<T>(value: T, resolve: RefResolver): T {
  if (typeof value === 'string') {
    return value.replace(REF_RE, (_m, kind?: string, key?: string) => {
      if (!kind) return resolve('everyone', '') ?? '<pending:everyone>';
      return resolve(kind as 'role' | 'channel', key!) ?? `<pending:${kind}:${key}>`;
    }) as T;
  }
  if (Array.isArray(value)) return value.map((v) => resolveRefs(v, resolve)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveRefs(v, resolve);
    return out as T;
  }
  return value;
}

export function hasPending(value: unknown): boolean {
  return JSON.stringify(value).includes('<pending:');
}

export const CHANNEL_TYPE: Record<ChannelKind | 'category', number> = {
  text: 0,
  voice: 2,
  category: 4,
  announcement: 5,
  stage: 13,
  forum: 15,
};

export function desiredRole(spec: RoleSpec): Record<string, unknown> {
  return {
    name: spec.name,
    color: spec.color,
    hoist: spec.hoist,
    mentionable: spec.mentionable,
    permissions: permString(spec.permissions),
  };
}

interface MergedOverwrite {
  allow: Set<Perm>;
  deny: Set<Perm>;
}

/** Category overwrites, then channel-specific overrides per target (channel wins on conflicts). */
export function mergeOverwrites(base: OverwriteSpec[], extra: OverwriteSpec[] = []): OverwriteSpec[] {
  const map = new Map<string, MergedOverwrite>();
  const get = (t: string) => {
    let m = map.get(t);
    if (!m) map.set(t, (m = { allow: new Set(), deny: new Set() }));
    return m;
  };
  for (const o of base) {
    const m = get(o.target);
    o.allow?.forEach((p) => {
      m.allow.add(p);
      m.deny.delete(p);
    });
    o.deny?.forEach((p) => {
      m.deny.add(p);
      m.allow.delete(p);
    });
  }
  for (const o of extra) {
    const m = get(o.target);
    o.allow?.forEach((p) => {
      m.allow.add(p);
      m.deny.delete(p);
    });
    o.deny?.forEach((p) => {
      m.deny.add(p);
      m.allow.delete(p);
    });
  }
  return [...map.entries()]
    .map(([target, m]) => ({
      target: target as OverwriteSpec['target'],
      allow: [...m.allow],
      deny: [...m.deny],
    }))
    .filter((o) => o.allow.length > 0 || o.deny.length > 0);
}

export function overwritesToRaw(list: OverwriteSpec[]) {
  return list.map((o) => ({
    id: o.target === '@everyone' ? ref.everyone : ref.role(o.target.slice(5)),
    type: 0 as const,
    allow: permBits(o.allow ?? []).toString(),
    deny: permBits(o.deny ?? []).toString(),
  }));
}

export function desiredCategory(spec: CategorySpec): Record<string, unknown> {
  return {
    name: spec.name,
    type: CHANNEL_TYPE.category,
    permission_overwrites: overwritesToRaw(spec.overwrites),
  };
}

/** Discord channel flag: forum posts must have a tag. */
export const FORUM_REQUIRE_TAG = 16;

export function desiredChannel(
  spec: ChannelSpec,
  bp: Blueprint,
  communityEnabled: boolean,
): Record<string, unknown> {
  const cat = bp.categories.find((c) => c.key === spec.category);
  const overwrites = mergeOverwrites(cat?.overwrites ?? [], spec.overwrites);
  let kind = spec.kind;
  // Announcement channels require a Community server; fall back to text if community is disabled by choice.
  if (kind === 'announcement' && !communityEnabled) kind = 'text';
  const body: Record<string, unknown> = {
    name: spec.name,
    type: CHANNEL_TYPE[kind],
    parent_id: ref.channel(spec.category),
    permission_overwrites: overwritesToRaw(overwrites),
  };
  if (kind === 'text' || kind === 'announcement' || kind === 'forum') {
    body.topic = spec.topic ?? '';
    body.nsfw = false;
  }
  if (kind === 'text' || kind === 'forum') body.rate_limit_per_user = spec.slowmode ?? 0;
  if (kind === 'voice') body.user_limit = spec.userLimit ?? 0;
  if (kind === 'forum' && spec.forum) {
    body.available_tags = spec.forum.tags.map((t) => ({ name: t.name, moderated: t.moderated ?? false }));
    body.default_forum_layout = spec.forum.layout ?? 1;
    body.default_sort_order = spec.forum.sort ?? 0;
    body.flags = spec.forum.requireTag ? FORUM_REQUIRE_TAG : 0;
  }
  return body;
}

export function desiredAutoMod(spec: AutoModSpec, alertChannelKey: string): Record<string, unknown> {
  const actions: Record<string, unknown>[] = [];
  for (const a of spec.actions) {
    if (a === 'block')
      actions.push({ type: 1, metadata: spec.blockMessage ? { custom_message: spec.blockMessage } : {} });
    if (a === 'alert') actions.push({ type: 2, metadata: { channel_id: ref.channel(alertChannelKey) } });
    if (a === 'timeout')
      actions.push({ type: 3, metadata: { duration_seconds: spec.timeoutSeconds ?? 600 } });
    if (a === 'block_interaction') actions.push({ type: 4 });
  }
  return {
    name: spec.name,
    event_type: spec.eventType,
    trigger_type: spec.triggerType,
    trigger_metadata: spec.triggerMetadata,
    actions,
    enabled: true,
    exempt_roles: spec.exemptRoles.map((r) => ref.role(r)),
    exempt_channels: (spec.exemptChannels ?? []).map((c) => ref.channel(c)),
  };
}

const BUTTON_STYLE = { primary: 1, secondary: 2, success: 3, danger: 4, link: 5 } as const;

export function messageBody(payload: MessagePayloadSpec): MessageBody {
  const embeds = payload.embeds.map((e) => {
    const out: Record<string, unknown> = { color: e.color ?? BRAND.colors.electricBlue };
    if (e.title) out.title = e.title;
    if (e.description) out.description = e.description;
    if (e.fields?.length)
      out.fields = e.fields.map((f) => ({ name: f.name, value: f.value, inline: f.inline ?? false }));
    if (e.footer) out.footer = { text: e.footer };
    if (e.image) out.image = { url: e.image };
    if (e.thumbnail) out.thumbnail = { url: e.thumbnail };
    return out;
  });
  const components = (payload.rows ?? []).map((row) => {
    if (Array.isArray(row)) {
      return {
        type: 1,
        components: row.map((b) =>
          b.style === 'link'
            ? { type: 2, style: 5, label: b.label, url: b.url }
            : { type: 2, style: BUTTON_STYLE[b.style], label: b.label, custom_id: b.customId },
        ),
      };
    }
    return {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: row.customId,
          placeholder: row.placeholder,
          min_values: row.minValues,
          max_values: row.maxValues,
          options: row.options.map((o) => ({
            label: o.label,
            value: o.value,
            ...(o.description ? { description: o.description } : {}),
          })),
        },
      ],
    };
  });
  return {
    ...(payload.content ? { content: payload.content } : {}),
    embeds,
    components,
    allowed_mentions: { parse: [] },
  };
}

/** Keep existing tag IDs when tag names match, so posts keep their tags after an update. */
export function mergeTags(desired: RawForumTag[], actual: RawForumTag[] = []): RawForumTag[] {
  return desired.map((t) => {
    const existing = actual.find((a) => a.name.toLowerCase() === t.name.toLowerCase());
    return existing?.id
      ? { id: existing.id, name: t.name, moderated: t.moderated }
      : { name: t.name, moderated: t.moderated };
  });
}
