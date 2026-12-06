import { createHash } from 'node:crypto';

export interface SpamConfig {
  maxMessages: number;
  windowSeconds: number;
  duplicateThreshold: number;
}

export interface SpamVerdict {
  spam: boolean;
  reason?: string;
}

/** Sliding-window rate and duplicate detection per user. Memory-bounded; state is ephemeral by design. */
export class SpamTracker {
  private readonly events = new Map<string, { at: number; hash: string; channel: string }[]>();
  private lastSweep = 0;

  check(userId: string, channelId: string, content: string, now: number, cfg: SpamConfig): SpamVerdict {
    this.sweep(now, cfg);
    const hash = createHash('sha1').update(content.trim().toLowerCase().replace(/\s+/g, ' ')).digest('hex');
    const windowMs = cfg.windowSeconds * 1000;
    const list = (this.events.get(userId) ?? []).filter((e) => now - e.at < windowMs * 4);
    list.push({ at: now, hash, channel: channelId });
    this.events.set(userId, list.slice(-50));
    const recent = list.filter((e) => now - e.at < windowMs);
    if (recent.length > cfg.maxMessages) {
      return { spam: true, reason: `${recent.length} messages in ${cfg.windowSeconds}s` };
    }
    if (content.trim().length >= 3) {
      const dupes = list.filter((e) => e.hash === hash);
      if (dupes.length >= cfg.duplicateThreshold) {
        const channels = new Set(dupes.map((d) => d.channel)).size;
        return {
          spam: true,
          reason:
            channels > 1
              ? `Same message posted in ${channels} channels`
              : `Same message repeated ${dupes.length} times`,
        };
      }
    }
    return { spam: false };
  }

  reset(userId: string): void {
    this.events.delete(userId);
  }

  private sweep(now: number, cfg: SpamConfig) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    const horizon = cfg.windowSeconds * 4000;
    for (const [k, v] of this.events) if (!v.some((e) => now - e.at < horizon)) this.events.delete(k);
  }
}

export interface RaidConfig {
  joinThreshold: number;
  windowSeconds: number;
}

/** Join-rate detector: flags a raid when joins within the window reach the threshold. */
export class RaidDetector {
  private joins: number[] = [];
  private activeUntil = 0;

  recordJoin(now: number, cfg: RaidConfig): { raid: boolean; count: number; started: boolean } {
    const windowMs = cfg.windowSeconds * 1000;
    this.joins = this.joins.filter((t) => now - t < windowMs);
    this.joins.push(now);
    const raid = this.joins.length >= cfg.joinThreshold;
    const started = raid && now > this.activeUntil;
    if (raid) this.activeUntil = now + windowMs * 4;
    return { raid, count: this.joins.length, started };
  }

  isActive(now: number): boolean {
    return now <= this.activeUntil;
  }
}

export function mentionCount(
  content: string,
  mentionedUsers: number,
  mentionedRoles: number,
  everyone: boolean,
): number {
  return mentionedUsers + mentionedRoles + (everyone ? 5 : 0) + (/@(everyone|here)/.test(content) ? 1 : 0);
}
