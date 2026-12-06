import { describe, expect, it } from 'vitest';
import { RaidDetector, SpamTracker } from '../../src/bot/lib/spam.js';

const cfg = { maxMessages: 5, windowSeconds: 8, duplicateThreshold: 3 };

describe('SpamTracker', () => {
  it('flags message floods within the window', () => {
    const t = new SpamTracker();
    let flagged = false;
    for (let n = 0; n < 6; n++) flagged = t.check('u', 'c', `message number ${n}`, 1000 + n * 100, cfg).spam;
    expect(flagged).toBe(true);
  });

  it('does not flag normal conversation pace', () => {
    const t = new SpamTracker();
    for (let n = 0; n < 20; n++) expect(t.check('u', 'c', `message ${n}`, n * 3000, cfg).spam).toBe(false);
  });

  it('flags duplicates across channels', () => {
    const t = new SpamTracker();
    t.check('u', 'a', 'Buy my token now', 0, cfg);
    t.check('u', 'b', 'buy my token   now', 10_000, cfg);
    const v = t.check('u', 'c', 'Buy my token now', 20_000, cfg);
    expect(v.spam).toBe(true);
    expect(v.reason).toMatch(/3 channels/);
  });

  it('isolates users', () => {
    const t = new SpamTracker();
    for (let n = 0; n < 5; n++) t.check('a', 'c', `x${n}`, n, cfg);
    expect(t.check('b', 'c', 'hello', 6, cfg).spam).toBe(false);
  });
});

describe('RaidDetector', () => {
  it('detects bursts of joins and reports the start once', () => {
    const r = new RaidDetector();
    const c = { joinThreshold: 5, windowSeconds: 10 };
    const results = Array.from({ length: 7 }, (_, n) => r.recordJoin(n * 500, c));
    expect(results.filter((x) => x.started)).toHaveLength(1);
    expect(results[4]!.raid).toBe(true);
    expect(r.isActive(4000)).toBe(true);
  });

  it('ignores steady organic joins', () => {
    const r = new RaidDetector();
    const c = { joinThreshold: 5, windowSeconds: 10 };
    for (let n = 0; n < 50; n++) expect(r.recordJoin(n * 5000, c).raid).toBe(false);
  });
});
