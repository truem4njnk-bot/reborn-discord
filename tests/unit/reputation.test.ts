import { describe, expect, it } from 'vitest';
import { computeAward } from '../../src/bot/lib/reputation.js';

const cfg = { cooldownSeconds: 60, dailyCap: 3, minMessageLength: 15 };
const fresh = { points: 0, lastAwardAt: 0, day: '', dayPoints: 0 };
const good = 'I shipped the new onboarding flow today, feedback welcome';

describe('reputation', () => {
  it('awards genuine messages', () => {
    expect(computeAward(fresh, good, 1_000_000, cfg).award).toBe(1);
  });
  it.each([
    ['short', 'nice one'],
    ['emoji/link only', '<:a:123> https://x.com/a https://x.com/b'],
    ['repeated chars', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa wow such'],
  ])('rejects %s', (_label, text) => {
    expect(computeAward(fresh, text, 1_000_000, cfg).award).toBe(0);
  });
  it('enforces cooldown, duplicates and daily cap', () => {
    const now = Date.UTC(2026, 0, 1, 12);
    expect(computeAward({ ...fresh, lastAwardAt: now - 10_000 }, good, now, cfg).reason).toBe('cooldown');
    const first = computeAward(fresh, good, now, cfg);
    expect(computeAward(fresh, good, now, cfg, first.hash).reason).toBe('duplicate');
    expect(computeAward({ ...fresh, day: '2026-01-01', dayPoints: 3 }, good, now, cfg).reason).toBe(
      'daily cap',
    );
    expect(computeAward({ ...fresh, day: '2025-12-31', dayPoints: 3 }, good, now, cfg).award).toBe(1);
  });
});
