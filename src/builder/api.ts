import { DiscordAPIError, REST, Routes } from 'discord.js';

/** Minimal raw shapes used by the builder. Mirrors Discord API v10 JSON. */
export interface RawOverwrite {
  id: string;
  type: 0 | 1;
  allow: string;
  deny: string;
}

export interface RawRole {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  position: number;
  permissions: string;
  managed: boolean;
  mentionable: boolean;
  tags?: { bot_id?: string; integration_id?: string };
}

export interface RawForumTag {
  id?: string;
  name: string;
  moderated: boolean;
  emoji_id?: string | null;
  emoji_name?: string | null;
}

export interface RawChannel {
  id: string;
  type: number;
  name: string;
  position: number;
  parent_id?: string | null;
  topic?: string | null;
  nsfw?: boolean;
  rate_limit_per_user?: number;
  user_limit?: number;
  permission_overwrites?: RawOverwrite[];
  available_tags?: RawForumTag[];
  default_forum_layout?: number;
  default_sort_order?: number | null;
  /** Channel flags; for forums bit 16 = REQUIRE_TAG. */
  flags?: number;
}

export interface RawGuild {
  id: string;
  name: string;
  owner_id: string;
  features: string[];
  verification_level: number;
  explicit_content_filter: number;
  default_message_notifications: number;
  description: string | null;
  preferred_locale: string;
  system_channel_id: string | null;
  system_channel_flags: number;
  rules_channel_id: string | null;
  public_updates_channel_id: string | null;
  safety_alerts_channel_id?: string | null;
}

export interface RawAutoModAction {
  type: 1 | 2 | 3 | 4;
  metadata?: { channel_id?: string; duration_seconds?: number; custom_message?: string };
}

export interface RawAutoModRule {
  id: string;
  name: string;
  event_type: number;
  trigger_type: number;
  trigger_metadata: Record<string, unknown>;
  actions: RawAutoModAction[];
  enabled: boolean;
  exempt_roles: string[];
  exempt_channels: string[];
}

export interface RawMessage {
  id: string;
  channel_id: string;
  author: { id: string; bot?: boolean };
  content: string;
  embeds: Record<string, unknown>[];
  components?: Record<string, unknown>[];
  pinned: boolean;
}

export interface RawMember {
  user?: { id: string };
  roles: string[];
}

export interface MessageBody {
  content?: string;
  embeds?: Record<string, unknown>[];
  components?: Record<string, unknown>[];
  allowed_mentions?: { parse: string[] };
}

/**
 * Narrow Discord surface used by the Server Builder. Real implementation: {@link RestGuildApi} on top of
 * @discordjs/rest, which implements Discord's rate-limit buckets, global limits and 429 retry-after handling.
 */
/** One entry of a bulk channel position update. Never includes parent_id (see setChannelPositions). */
export interface ChannelPosition {
  id: string;
  position: number;
}

export interface GuildApi {
  getGuild(): Promise<RawGuild>;
  patchGuild(body: Record<string, unknown>): Promise<RawGuild>;
  listRoles(): Promise<RawRole[]>;
  createRole(body: Record<string, unknown>): Promise<RawRole>;
  patchRole(id: string, body: Record<string, unknown>): Promise<RawRole>;
  deleteRole(id: string): Promise<void>;
  setRolePositions(positions: { id: string; position: number }[]): Promise<RawRole[]>;
  listChannels(): Promise<RawChannel[]>;
  createChannel(body: Record<string, unknown>): Promise<RawChannel>;
  patchChannel(id: string, body: Record<string, unknown>): Promise<RawChannel>;
  deleteChannel(id: string): Promise<void>;
  /**
   * Bulk position update (PATCH /guilds/{id}/channels). Positions only: Discord rejects a bulk request in which more
   * than one entry carries `parent_id` ("Only one channel can have a parent_id modified at a time"), so category
   * changes go through {@link GuildApi.patchChannel}, one channel per request.
   */
  setChannelPositions(positions: ChannelPosition[]): Promise<void>;
  listAutoModRules(): Promise<RawAutoModRule[]>;
  createAutoModRule(body: Record<string, unknown>): Promise<RawAutoModRule>;
  patchAutoModRule(id: string, body: Record<string, unknown>): Promise<RawAutoModRule>;
  deleteAutoModRule(id: string): Promise<void>;
  getMessage(channelId: string, messageId: string): Promise<RawMessage | null>;
  listRecentMessages(channelId: string, limit: number): Promise<RawMessage[]>;
  createMessage(channelId: string, body: MessageBody): Promise<RawMessage>;
  editMessage(channelId: string, messageId: string, body: MessageBody): Promise<RawMessage>;
  deleteMessage(channelId: string, messageId: string): Promise<void>;
  pinMessage(channelId: string, messageId: string): Promise<void>;
  unpinMessage(channelId: string, messageId: string): Promise<void>;
  getMember(userId: string): Promise<RawMember | null>;
  addMemberRole(userId: string, roleId: string): Promise<void>;
}

export function isNotFound(err: unknown): boolean {
  return err instanceof DiscordAPIError ? err.status === 404 : (err as { status?: number })?.status === 404;
}

async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function ignoreNotFound(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

export interface RestGuildApiOptions {
  token: string;
  guildId: string;
  /** Override for integration tests against a local fake Discord API. */
  apiBase?: string;
  reason?: string;
  rest?: REST;
}

export function createRest(token: string, apiBase?: string): REST {
  const rest = new REST({ version: '10', ...(apiBase ? { api: apiBase } : {}), retries: 3, timeout: 15_000 });
  rest.setToken(token);
  return rest;
}

export class RestGuildApi implements GuildApi {
  private readonly rest: REST;
  private readonly g: string;
  private readonly reason: string;

  constructor(opts: RestGuildApiOptions) {
    this.rest = opts.rest ?? createRest(opts.token, opts.apiBase);
    this.g = opts.guildId;
    this.reason = opts.reason ?? 'REBORN Server Builder';
  }

  private w(body: unknown) {
    return { body, reason: this.reason };
  }

  getGuild() {
    return this.rest.get(Routes.guild(this.g)) as Promise<RawGuild>;
  }
  patchGuild(body: Record<string, unknown>) {
    return this.rest.patch(Routes.guild(this.g), this.w(body)) as Promise<RawGuild>;
  }
  listRoles() {
    return this.rest.get(Routes.guildRoles(this.g)) as Promise<RawRole[]>;
  }
  createRole(body: Record<string, unknown>) {
    return this.rest.post(Routes.guildRoles(this.g), this.w(body)) as Promise<RawRole>;
  }
  patchRole(id: string, body: Record<string, unknown>) {
    return this.rest.patch(Routes.guildRole(this.g, id), this.w(body)) as Promise<RawRole>;
  }
  deleteRole(id: string) {
    return ignoreNotFound(this.rest.delete(Routes.guildRole(this.g, id), { reason: this.reason }));
  }
  setRolePositions(positions: { id: string; position: number }[]) {
    return this.rest.patch(Routes.guildRoles(this.g), this.w(positions)) as Promise<RawRole[]>;
  }
  listChannels() {
    return this.rest.get(Routes.guildChannels(this.g)) as Promise<RawChannel[]>;
  }
  createChannel(body: Record<string, unknown>) {
    return this.rest.post(Routes.guildChannels(this.g), this.w(body)) as Promise<RawChannel>;
  }
  patchChannel(id: string, body: Record<string, unknown>) {
    return this.rest.patch(Routes.channel(id), this.w(body)) as Promise<RawChannel>;
  }
  deleteChannel(id: string) {
    return ignoreNotFound(this.rest.delete(Routes.channel(id), { reason: this.reason }));
  }
  async setChannelPositions(positions: ChannelPosition[]) {
    if (!positions.length) return;
    // Rebuild each entry so that no parent_id / lock_permissions can ever reach the bulk endpoint.
    const body = positions.map(({ id, position }) => ({ id, position }));
    await this.rest.patch(Routes.guildChannels(this.g), this.w(body));
  }
  listAutoModRules() {
    return this.rest.get(Routes.guildAutoModerationRules(this.g)) as Promise<RawAutoModRule[]>;
  }
  createAutoModRule(body: Record<string, unknown>) {
    return this.rest.post(Routes.guildAutoModerationRules(this.g), this.w(body)) as Promise<RawAutoModRule>;
  }
  patchAutoModRule(id: string, body: Record<string, unknown>) {
    return this.rest.patch(
      Routes.guildAutoModerationRule(this.g, id),
      this.w(body),
    ) as Promise<RawAutoModRule>;
  }
  deleteAutoModRule(id: string) {
    return ignoreNotFound(
      this.rest.delete(Routes.guildAutoModerationRule(this.g, id), { reason: this.reason }),
    );
  }
  getMessage(channelId: string, messageId: string) {
    return orNull(this.rest.get(Routes.channelMessage(channelId, messageId)) as Promise<RawMessage>);
  }
  async listRecentMessages(channelId: string, limit: number) {
    const res = await orNull(
      this.rest.get(Routes.channelMessages(channelId), {
        query: new URLSearchParams({ limit: String(Math.min(100, Math.max(1, limit))) }),
      }) as Promise<RawMessage[]>,
    );
    return res ?? [];
  }
  createMessage(channelId: string, body: MessageBody) {
    return this.rest.post(Routes.channelMessages(channelId), { body }) as Promise<RawMessage>;
  }
  editMessage(channelId: string, messageId: string, body: MessageBody) {
    return this.rest.patch(Routes.channelMessage(channelId, messageId), { body }) as Promise<RawMessage>;
  }
  deleteMessage(channelId: string, messageId: string) {
    return ignoreNotFound(
      this.rest.delete(Routes.channelMessage(channelId, messageId), { reason: this.reason }),
    );
  }
  async pinMessage(channelId: string, messageId: string) {
    await this.rest.put(Routes.channelMessagesPin(channelId, messageId), { reason: this.reason });
  }
  unpinMessage(channelId: string, messageId: string) {
    return ignoreNotFound(
      this.rest.delete(Routes.channelMessagesPin(channelId, messageId), { reason: this.reason }),
    );
  }
  getMember(userId: string) {
    return orNull(this.rest.get(Routes.guildMember(this.g, userId)) as Promise<RawMember>);
  }
  async addMemberRole(userId: string, roleId: string) {
    await this.rest.put(Routes.guildMemberRole(this.g, userId, roleId), { reason: this.reason });
  }
}
