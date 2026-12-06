import { createHash } from 'node:crypto';

export interface RepState {
  points: number;
  lastAwardAt: number;
  day: string;
  dayPoints: number;
}

export interface RepConfig {
  cooldownSeconds: number;
  dailyCap: number;
  minMessageLength: number;
}

/**
 * Spam-resistant activity points: at most 1 point per cooldown window, a daily cap, minimum substance, and no points
 * for repeated or low-effort content (emoji-only, links-only, single repeated characters).
 */
export function computeAward(
  state: RepState,
  content: string,
  now: number,
  cfg: RepConfig,
  lastHash?: string,
): { award: number; hash: string; reason: string } {
  const text = content.trim();
  const hash = createHash('sha1').update(text.toLowerCase()).digest('hex');
  const day = new Date(now).toISOString().slice(0, 10);
  const dayPoints = state.day === day ? state.dayPoints : 0;
  const words = text
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]{2,}/u.test(w));
  if (text.length < cfg.minMessageLength) return { award: 0, hash, reason: 'too short' };
  if (words.length < 3) return { award: 0, hash, reason: 'low effort' };
  if (/(.)\1{9,}/u.test(text)) return { award: 0, hash, reason: 'repeated characters' };
  if (lastHash && lastHash === hash) return { award: 0, hash, reason: 'duplicate' };
  if (now - state.lastAwardAt < cfg.cooldownSeconds * 1000) return { award: 0, hash, reason: 'cooldown' };
  if (dayPoints >= cfg.dailyCap) return { award: 0, hash, reason: 'daily cap' };
  return { award: 1, hash, reason: 'ok' };
}
