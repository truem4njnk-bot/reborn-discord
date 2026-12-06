/**
 * Parses a start time: ISO 8601 ("2026-12-10T18:00Z", "2026-12-10 18:00" = UTC), unix seconds, or relative ("in 2h",
 * "90m", "3d"). Returns epoch ms or throws with a user-facing message.
 */
export function parseStartTime(input: string, now = Date.now()): number {
  const v = input.trim();
  const rel = v.match(/^(?:in\s+)?(\d{1,4})\s*(m|min|minutes?|h|hours?|d|days?)$/i);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2]!.toLowerCase()[0];
    const ms = unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    return now + n * ms;
  }
  if (/^\d{10}$/.test(v)) return Number(v) * 1000;
  const iso = v.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`;
  const t = Date.parse(withZone);
  if (Number.isNaN(t))
    throw new Error('Invalid time. Use ISO format like 2026-12-10 18:00 (UTC) or relative like "in 2h".');
  return t;
}

export function assertFuture(ts: number, now = Date.now(), maxDays = 365): void {
  if (ts < now + 60_000) throw new Error('The start time must be at least one minute in the future.');
  if (ts > now + maxDays * 86_400_000) throw new Error(`The start time must be within ${maxDays} days.`);
}

export function discordTimestamp(ms: number, style: 'F' | 'R' | 'f' | 'D' = 'F'): string {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

export function daysBetween(a: number, b: number): number {
  return Math.floor(Math.abs(b - a) / 86_400_000);
}
