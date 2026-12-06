import { describe, expect, it } from 'vitest';
import { buildGrowthReport, crossedMilestones } from '../../src/bot/lib/analytics.js';
import { detectBump } from '../../src/bot/lib/disboard.js';
import { attributeJoin } from '../../src/bot/lib/invites.js';
import { openDb } from '../../src/core/db.js';

const DISBOARD = '302050872383242240';

describe('invite attribution', () => {
  const before = new Map([
    ['aaa', { code: 'aaa', uses: 3, inviterId: '1' }],
    ['bbb', { code: 'bbb', uses: 0, inviterId: '2', maxUses: 1 }],
  ]);
  it('attributes to the single invite whose counter moved', () => {
    const r = attributeJoin(before, [
      { code: 'aaa', uses: 4 },
      { code: 'bbb', uses: 0, maxUses: 1 },
    ]);
    expect(r).toMatchObject({ code: 'aaa', source: 'invite', ambiguous: false });
  });
  it('attributes to a max-use invite that vanished', () => {
    expect(attributeJoin(before, [{ code: 'aaa', uses: 3 }]).code).toBe('bbb');
  });
  it('detects vanity joins', () => {
    expect(
      attributeJoin(
        before,
        [
          { code: 'aaa', uses: 3 },
          { code: 'bbb', uses: 0, maxUses: 1 },
        ],
        { before: 5, after: 6 },
      ).source,
    ).toBe('vanity');
  });
  it('marks simultaneous joins as ambiguous and unknown sources as unknown', () => {
    expect(
      attributeJoin(before, [
        { code: 'aaa', uses: 4 },
        { code: 'ccc', uses: 1 },
        { code: 'bbb', uses: 0, maxUses: 1 },
      ]).ambiguous,
    ).toBe(true);
    expect(
      attributeJoin(before, [
        { code: 'aaa', uses: 3 },
        { code: 'bbb', uses: 0, maxUses: 1 },
      ]).source,
    ).toBe('unknown');
  });
});

describe('DISBOARD bump detection', () => {
  it('detects a successful bump from DISBOARD only', () => {
    const msg = {
      authorId: DISBOARD,
      content: '',
      embeds: [{ description: 'Bump done! :thumbsup:\nCheck it out on DISBOARD.' }],
      interactionUserId: '42',
      interactionName: 'bump',
    };
    expect(detectBump(msg, DISBOARD)).toEqual({ success: true, userId: '42' });
    expect(detectBump({ ...msg, authorId: '123' }, DISBOARD).success).toBe(false);
  });
  it('ignores cooldown responses', () => {
    const msg = {
      authorId: DISBOARD,
      content: '',
      embeds: [{ description: 'Please wait another 87 minutes until the server can be bumped' }],
      interactionUserId: '42',
      interactionName: 'bump',
    };
    expect(detectBump(msg, DISBOARD).success).toBe(false);
  });
});

describe('growth analytics', () => {
  it('computes joins, retention and sources from stored events', () => {
    const db = openDb(':memory:');
    const g = 'g';
    const now = Date.UTC(2026, 5, 15, 12);
    const day = 86_400_000;
    const ins = db.prepare(
      'INSERT INTO members (guild_id, user_id, joined_at, left_at, verified_at, invite_code) VALUES (?, ?, ?, ?, ?, ?)',
    );
    ins.run(g, 'a', now - 10 * day, null, now - 10 * day, 'x');
    ins.run(g, 'b', now - 9 * day, now - 8 * day, now - 9 * day, 'x');
    ins.run(g, 'c', now - 2 * day, null, null, 'y');
    db.prepare("INSERT INTO invites (guild_id, code, uses, label) VALUES (?, 'x', 2, 'x-bio')").run(g);
    const ev = db.prepare('INSERT INTO member_events (guild_id, user_id, type, at) VALUES (?, ?, ?, ?)');
    ev.run(g, 'c', 'join', now - 2 * day);
    ev.run(g, 'b', 'leave', now - 8 * day);
    const r = buildGrowthReport(db, g, now, 7);
    expect(r.joins).toBe(1);
    expect(r.retentionCohortSize).toBe(2);
    expect(r.retention7d).toBe(0.5);
    expect(buildGrowthReport(db, g, now, 30).topSources[0]).toMatchObject({
      source: 'x-bio',
      joins: 2,
      retained: 1,
    });
  });
  it('reports milestones once', () => {
    expect(crossedMilestones(0, 260, [50, 100, 250, 500], new Set([50]))).toEqual([100, 250]);
  });
});
