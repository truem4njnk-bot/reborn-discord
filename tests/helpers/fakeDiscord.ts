import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  RawAutoModRule,
  RawChannel,
  RawGuild,
  RawMember,
  RawMessage,
  RawRole,
} from '../../src/builder/api.js';

/**
 * In-memory fake of the subset of Discord REST v10 used by the Server Builder. It enforces the platform rules that
 * matter for correctness (Community prerequisites, announcement channels, AutoMod singleton limits, 404s, 429s).
 */
export class FakeDiscord {
  private seq = 1_100_000_000_000_000_000n;
  server!: Server;
  baseUrl = '';
  guild: RawGuild;
  roles: RawRole[] = [];
  channels: RawChannel[] = [];
  /** Every bulk PATCH /guilds/{id}/channels body received, for assertions. */
  bulkChannelPatches: { id: string; position: number; parent_id?: string; lock_permissions?: boolean }[][] =
    [];
  automod: RawAutoModRule[] = [];
  messages = new Map<string, RawMessage[]>();
  members = new Map<string, RawMember>();
  requests: { method: string; path: string }[] = [];
  /** Respond 429 to the next N requests matching a path fragment (rate-limit handling test). */
  rateLimitNext: { fragment: string; count: number } | null = null;
  failNext: { method: string; fragment: string } | null = null;
  /** Channel changes rejected with 50013, for assertions. */
  rejected: { method: string; channelId: string | null; reason: string }[] = [];

  constructor(
    readonly guildId = '900000000000000001',
    readonly appId = '900000000000000099',
  ) {
    this.guild = {
      id: guildId,
      name: 'REBORN Test',
      owner_id: '900000000000000002',
      features: [],
      verification_level: 0,
      explicit_content_filter: 0,
      default_message_notifications: 0,
      description: null,
      preferred_locale: 'en-US',
      system_channel_id: null,
      system_channel_flags: 0,
      rules_channel_id: null,
      public_updates_channel_id: null,
      safety_alerts_channel_id: null,
    };
    this.roles.push({
      id: guildId,
      name: '@everyone',
      color: 0,
      hoist: false,
      position: 0,
      permissions: '1071698660929',
      managed: false,
      mentionable: false,
    });
    const botRole: RawRole = {
      id: this.id(),
      name: 'REBORN',
      color: 0,
      hoist: false,
      position: 1,
      permissions: '8',
      managed: true,
      mentionable: false,
      tags: { bot_id: appId },
    };
    this.roles.push(botRole);
    this.members.set(appId, { user: { id: appId }, roles: [botRole.id] });
  }

  id(): string {
    return (this.seq++).toString();
  }

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      void this.handle(req, res);
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    const { port } = this.server.address() as AddressInfo;
    this.baseUrl = `http://127.0.0.1:${port}/api`;
    return this.baseUrl;
  }

  async stop(): Promise<void> {
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  botRole(): RawRole {
    return this.roles.find((r) => r.tags?.bot_id === this.appId)!;
  }

  /** Moves the bot role to the top (as the owner is instructed to do after inviting). */
  raiseBotRole(): void {
    const max = Math.max(...this.roles.map((r) => r.position));
    this.botRole().position = max + 1;
  }

  // ── Discord's permission rules for non-Administrator bots (independent of the product code on purpose) ────────
  private static readonly VIEW = 1n << 10n;
  private static readonly MANAGE_CHANNELS = 1n << 4n;
  private static readonly MANAGE_ROLES = 1n << 28n;
  private static readonly ADMIN = 1n << 3n;
  private static readonly ALL = (1n << 64n) - 1n;

  /** Sets the bot's managed role to an explicit permission list (e.g. the BUILD profile without Administrator). */
  setBotPermissions(bits: bigint): void {
    this.botRole().permissions = bits.toString();
  }

  private botBase(): bigint {
    const member = this.members.get(this.appId)!;
    let p = BigInt(this.roles.find((r) => r.id === this.guildId)!.permissions);
    for (const id of member.roles) p |= BigInt(this.roles.find((r) => r.id === id)?.permissions ?? '0');
    return (p & FakeDiscord.ADMIN) !== 0n ? FakeDiscord.ALL : p;
  }

  /** Bot permissions in a channel with these overwrites; null = guild level. */
  private botIn(overwrites: RawChannel['permission_overwrites'] | null): bigint {
    let p = this.botBase();
    if (p === FakeDiscord.ALL || !overwrites) return p;
    const member = this.members.get(this.appId)!;
    const ev = overwrites.find((o) => o.id === this.guildId);
    if (ev) p = (p & ~BigInt(ev.deny)) | BigInt(ev.allow);
    let a = 0n;
    let d = 0n;
    for (const o of overwrites)
      if (o.type === 0 && member.roles.includes(o.id)) {
        a |= BigInt(o.allow);
        d |= BigInt(o.deny);
      }
    p = (p & ~d) | a;
    const mo = overwrites.find((o) => o.type === 1 && o.id === this.appId);
    if (mo) p = (p & ~BigInt(mo.deny)) | BigInt(mo.allow);
    return (p & FakeDiscord.VIEW) !== 0n ? p : 0n;
  }

  /** Returns a rejection reason, or null when Discord would accept the change. */
  private channelChangeDenied(ch: RawChannel | null, b: Record<string, unknown>): string | null {
    if (this.botBase() === FakeDiscord.ALL) return null;
    const member = this.members.get(this.appId)!;
    const parentId = ('parent_id' in b ? (b.parent_id as string | null) : ch?.parent_id) ?? null;
    const isCategory = (ch?.type ?? b.type) === 4;
    const parent = !isCategory && parentId ? this.channels.find((c) => c.id === parentId) : undefined;
    const own = ch
      ? this.botIn(ch.permission_overwrites ?? [])
      : this.botIn(parent?.permission_overwrites ?? null);
    if (
      (own & (FakeDiscord.VIEW | FakeDiscord.MANAGE_CHANNELS)) !==
      (FakeDiscord.VIEW | FakeDiscord.MANAGE_CHANNELS)
    )
      return 'no Manage Channels';
    if (!('permission_overwrites' in b)) return null;
    if ((own & FakeDiscord.MANAGE_ROLES) === 0n) return 'no Manage Roles';
    const bypass = (ch?.permission_overwrites ?? []).some(
      (o) =>
        (BigInt(o.allow) & FakeDiscord.MANAGE_ROLES) !== 0n &&
        ((o.type === 0 && member.roles.includes(o.id)) || (o.type === 1 && o.id === this.appId)),
    );
    if (bypass) return null;
    const before = new Map((ch?.permission_overwrites ?? []).map((o) => [`${o.type}:${o.id}`, o]));
    const after = new Map(
      ((b.permission_overwrites ?? []) as NonNullable<RawChannel['permission_overwrites']>).map((o) => [
        `${o.type}:${o.id}`,
        o,
      ]),
    );
    let touched = 0n;
    for (const k of new Set([...before.keys(), ...after.keys()])) {
      touched |= BigInt(before.get(k)?.allow ?? '0') ^ BigInt(after.get(k)?.allow ?? '0');
      touched |= BigInt(before.get(k)?.deny ?? '0') ^ BigInt(after.get(k)?.deny ?? '0');
    }
    const held = this.botIn(parent ? (parent.permission_overwrites ?? []) : null);
    return (touched & ~held) !== 0n
      ? `overwrite bits not held in parent: ${(touched & ~held).toString()}`
      : null;
  }

  private send(res: ServerResponse, status: number, body?: unknown) {
    if (body === undefined) {
      res.writeHead(status);
      return res.end();
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private error(res: ServerResponse, status: number, code: number, message: string) {
    this.send(res, status, { code, message });
  }

  private async body(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? JSON.parse(raw) : undefined;
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, 'http://x');
    const path = url.pathname.replace(/^\/api\/v10/, '');
    const method = req.method!;
    this.requests.push({ method, path });
    if (!req.headers.authorization?.startsWith('Bot ')) return this.error(res, 401, 0, '401: Unauthorized');
    if (this.rateLimitNext && path.includes(this.rateLimitNext.fragment) && this.rateLimitNext.count > 0) {
      this.rateLimitNext.count--;
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '0.05',
        'x-ratelimit-scope': 'user',
      });
      return res.end(
        JSON.stringify({ message: 'You are being rate limited.', retry_after: 0.05, global: false }),
      );
    }
    if (this.failNext && this.failNext.method === method && path.includes(this.failNext.fragment)) {
      this.failNext = null;
      return this.error(res, 400, 50035, 'Invalid Form Body (simulated)');
    }
    const body = (await this.body(req)) as Record<string, unknown> | Record<string, unknown>[] | undefined;
    const g = this.guildId;
    let m: RegExpMatchArray | null;

    if (path === `/guilds/${g}` && method === 'GET') return this.send(res, 200, this.guild);
    if (path === `/guilds/${g}` && method === 'PATCH') {
      const b = body as Record<string, unknown>;
      const features = (b.features as string[] | undefined) ?? this.guild.features;
      if (features.includes('COMMUNITY') && !this.guild.features.includes('COMMUNITY')) {
        const rules = (b.rules_channel_id as string) ?? this.guild.rules_channel_id;
        const updates = (b.public_updates_channel_id as string) ?? this.guild.public_updates_channel_id;
        if (
          !rules ||
          !updates ||
          this.guild.verification_level < 1 ||
          this.guild.explicit_content_filter !== 2
        )
          return this.error(res, 400, 50035, 'Community requirements not met');
      }
      Object.assign(this.guild, b);
      return this.send(res, 200, this.guild);
    }

    // Roles
    if (path === `/guilds/${g}/roles` && method === 'GET') return this.send(res, 200, this.roles);
    if (path === `/guilds/${g}/roles` && method === 'POST') {
      const b = body as Record<string, unknown>;
      for (const r of this.roles) if (r.id !== g && r.position >= 1) r.position++;
      const role: RawRole = {
        id: this.id(),
        name: String(b.name ?? 'new role'),
        color: Number(b.color ?? 0),
        hoist: Boolean(b.hoist),
        mentionable: Boolean(b.mentionable),
        permissions: String(b.permissions ?? '0'),
        position: 1,
        managed: false,
      };
      this.roles.push(role);
      return this.send(res, 200, role);
    }
    if (path === `/guilds/${g}/roles` && method === 'PATCH') {
      for (const p of body as { id: string; position: number }[]) {
        const r = this.roles.find((x) => x.id === p.id);
        if (!r) return this.error(res, 404, 10011, 'Unknown Role');
        r.position = p.position;
      }
      return this.send(res, 200, this.roles);
    }
    if ((m = path.match(new RegExp(`^/guilds/${g}/roles/(\\d+)$`)))) {
      const role = this.roles.find((r) => r.id === m![1]);
      if (!role) return this.error(res, 404, 10011, 'Unknown Role');
      if (method === 'PATCH') {
        Object.assign(role, body);
        return this.send(res, 200, role);
      }
      if (method === 'DELETE') {
        if (role.managed) return this.error(res, 400, 50028, 'Cannot delete managed role');
        this.roles = this.roles.filter((r) => r !== role);
        return this.send(res, 204);
      }
    }

    // Channels
    if (path === `/guilds/${g}/channels` && method === 'GET') return this.send(res, 200, this.channels);
    if (path === `/guilds/${g}/channels` && method === 'POST') {
      const b = body as Record<string, unknown>;
      if ((b.type === 5 || b.type === 13) && !this.guild.features.includes('COMMUNITY'))
        return this.error(res, 400, 50024, 'Cannot execute action on this channel type');
      if (b.parent_id && !this.channels.find((c) => c.id === b.parent_id && c.type === 4))
        return this.error(res, 400, 50035, 'Invalid parent');
      const deniedCreate = this.channelChangeDenied(null, b);
      if (deniedCreate) {
        this.rejected.push({ method, channelId: null, reason: deniedCreate });
        return this.error(res, 403, 50013, 'Missing Permissions');
      }
      const ch: RawChannel = {
        id: this.id(),
        type: Number(b.type ?? 0),
        name: String(b.name),
        position: this.channels.length,
        parent_id: (b.parent_id as string) ?? null,
        topic: (b.topic as string) ?? null,
        nsfw: Boolean(b.nsfw),
        rate_limit_per_user: Number(b.rate_limit_per_user ?? 0),
        user_limit: Number(b.user_limit ?? 0),
        permission_overwrites: (b.permission_overwrites as RawChannel['permission_overwrites']) ?? [],
        available_tags: ((b.available_tags as { name: string; moderated: boolean }[]) ?? []).map((t) => ({
          id: this.id(),
          name: t.name,
          moderated: Boolean(t.moderated),
          emoji_id: null,
          emoji_name: null,
        })),
        default_forum_layout: Number(b.default_forum_layout ?? 0),
        default_sort_order: (b.default_sort_order as number) ?? null,
        flags: Number(b.flags ?? 0),
      };
      this.channels.push(ch);
      return this.send(res, 201, ch);
    }
    if (path === `/guilds/${g}/channels` && method === 'PATCH') {
      const entries = body as {
        id: string;
        position: number;
        parent_id?: string;
        lock_permissions?: boolean;
      }[];
      this.bulkChannelPatches.push(entries.map((e) => ({ ...e })));
      // Mirrors Discord: a bulk position update may carry parent_id for at most one channel, whether or not the
      // value actually changes (observed in production: "Only one channel can have a parent_id modified at a time").
      if (entries.filter((e) => 'parent_id' in e).length > 1)
        return this.error(res, 400, 50035, 'Only one channel can have a parent_id modified at a time');
      for (const p of entries) {
        const c = this.channels.find((x) => x.id === p.id);
        if (!c) return this.error(res, 404, 10003, 'Unknown Channel');
        c.position = p.position;
        if (p.parent_id !== undefined) c.parent_id = p.parent_id;
      }
      return this.send(res, 204);
    }
    if ((m = path.match(/^\/channels\/(\d+)$/))) {
      const ch = this.channels.find((c) => c.id === m![1]);
      if (!ch) return this.error(res, 404, 10003, 'Unknown Channel');
      if (method === 'PATCH') {
        const b = body as Record<string, unknown>;
        const denied = this.channelChangeDenied(ch, b);
        if (denied) {
          this.rejected.push({ method, channelId: ch.id, reason: denied });
          return this.error(res, 403, 50013, 'Missing Permissions');
        }
        if (b.available_tags)
          b.available_tags = (b.available_tags as { id?: string; name: string; moderated: boolean }[]).map(
            (t) => ({
              id: t.id ?? this.id(),
              name: t.name,
              moderated: Boolean(t.moderated),
              emoji_id: null,
              emoji_name: null,
            }),
          );
        Object.assign(ch, b);
        return this.send(res, 200, ch);
      }
      if (method === 'DELETE') {
        this.channels = this.channels.filter((c) => c !== ch);
        return this.send(res, 200, ch);
      }
    }

    // Messages
    if ((m = path.match(/^\/channels\/(\d+)\/messages$/))) {
      const channelId = m[1]!;
      if (!this.channels.find((c) => c.id === channelId))
        return this.error(res, 404, 10003, 'Unknown Channel');
      const list = this.messages.get(channelId) ?? [];
      if (method === 'GET') {
        const limit = Number(url.searchParams.get('limit') ?? 50);
        return this.send(res, 200, [...list].reverse().slice(0, limit));
      }
      if (method === 'POST') {
        const b = body as Record<string, unknown>;
        const msg: RawMessage = {
          id: this.id(),
          channel_id: channelId,
          author: { id: this.appId, bot: true },
          content: String(b.content ?? ''),
          embeds: (b.embeds as Record<string, unknown>[]) ?? [],
          components: (b.components as Record<string, unknown>[]) ?? [],
          pinned: false,
        };
        list.push(msg);
        this.messages.set(channelId, list);
        return this.send(res, 200, msg);
      }
    }
    if ((m = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/))) {
      const list = this.messages.get(m[1]!) ?? [];
      const msg = list.find((x) => x.id === m![2]);
      if (!msg) return this.error(res, 404, 10008, 'Unknown Message');
      if (method === 'GET') return this.send(res, 200, msg);
      if (method === 'PATCH') {
        Object.assign(msg, body);
        return this.send(res, 200, msg);
      }
      if (method === 'DELETE') {
        this.messages.set(
          m[1]!,
          list.filter((x) => x !== msg),
        );
        return this.send(res, 204);
      }
    }
    if ((m = path.match(/^\/channels\/(\d+)\/messages\/pins\/(\d+)$/))) {
      const msg = (this.messages.get(m[1]!) ?? []).find((x) => x.id === m![2]);
      if (!msg) return this.error(res, 404, 10008, 'Unknown Message');
      msg.pinned = method === 'PUT';
      return this.send(res, 204);
    }

    // AutoMod
    if (path === `/guilds/${g}/auto-moderation/rules` && method === 'GET')
      return this.send(res, 200, this.automod);
    if (path === `/guilds/${g}/auto-moderation/rules` && method === 'POST') {
      const b = body as Record<string, unknown>;
      const t = Number(b.trigger_type);
      if ([3, 4, 5, 6].includes(t) && this.automod.some((r) => r.trigger_type === t))
        return this.error(res, 400, 20035, 'Maximum number of rules of this trigger type reached');
      const rule: RawAutoModRule = {
        id: this.id(),
        name: String(b.name),
        event_type: Number(b.event_type),
        trigger_type: t,
        trigger_metadata: { ...(b.trigger_metadata as object) },
        actions: (b.actions as RawAutoModRule['actions']) ?? [],
        enabled: Boolean(b.enabled),
        exempt_roles: (b.exempt_roles as string[]) ?? [],
        exempt_channels: (b.exempt_channels as string[]) ?? [],
      };
      this.automod.push(rule);
      return this.send(res, 200, rule);
    }
    if ((m = path.match(new RegExp(`^/guilds/${g}/auto-moderation/rules/(\\d+)$`)))) {
      const rule = this.automod.find((r) => r.id === m![1]);
      if (!rule) return this.error(res, 404, 10066, 'Unknown auto moderation rule');
      if (method === 'PATCH') {
        Object.assign(rule, body);
        return this.send(res, 200, rule);
      }
      if (method === 'DELETE') {
        this.automod = this.automod.filter((r) => r !== rule);
        return this.send(res, 204);
      }
    }

    // Members
    if ((m = path.match(new RegExp(`^/guilds/${g}/members/(\\d+)$`))) && method === 'GET') {
      const member = this.members.get(m[1]!);
      return member ? this.send(res, 200, member) : this.error(res, 404, 10007, 'Unknown Member');
    }
    if ((m = path.match(new RegExp(`^/guilds/${g}/members/(\\d+)/roles/(\\d+)$`))) && method === 'PUT') {
      const member = this.members.get(m[1]!);
      if (!member) return this.error(res, 404, 10007, 'Unknown Member');
      if (!member.roles.includes(m[2]!)) member.roles.push(m[2]!);
      return this.send(res, 204);
    }

    return this.error(res, 404, 0, `Fake Discord: no route for ${method} ${path}`);
  }
}
