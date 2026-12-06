import type { Db } from '../../core/db.js';

const DAY = 86_400_000;

export interface GrowthReport {
  periodDays: number;
  from: number;
  to: number;
  joins: number;
  leaves: number;
  netGrowth: number;
  verifications: number;
  verificationRate: number | null;
  retention7d: number | null;
  retentionCohortSize: number;
  activeMembers: number;
  messages: number;
  topSources: { source: string; joins: number; retained: number }[];
  bumps: number;
  memberCountStart: number | null;
  memberCountEnd: number | null;
}

/**
 * Aggregated, privacy-light analytics computed from the bot's own tables (counts only, no message content).
 * Retention: share of members who joined 7-14 days before `to` and are still in the server and verified.
 */
export function buildGrowthReport(db: Db, guildId: string, to = Date.now(), periodDays = 7): GrowthReport {
  const from = to - periodDays * DAY;
  const count = (sql: string, ...params: (string | number)[]) =>
    (db.prepare(sql).get(...params) as { n: number | null }).n ?? 0;
  const joins = count(
    "SELECT COUNT(*) AS n FROM member_events WHERE guild_id = ? AND type = 'join' AND at >= ? AND at < ?",
    guildId,
    from,
    to,
  );
  const leaves = count(
    "SELECT COUNT(*) AS n FROM member_events WHERE guild_id = ? AND type = 'leave' AND at >= ? AND at < ?",
    guildId,
    from,
    to,
  );
  const verifications = count(
    "SELECT COUNT(*) AS n FROM member_events WHERE guild_id = ? AND type = 'verify' AND at >= ? AND at < ?",
    guildId,
    from,
    to,
  );
  const cohortFrom = to - 14 * DAY;
  const cohortTo = to - 7 * DAY;
  const cohort = count(
    'SELECT COUNT(*) AS n FROM members WHERE guild_id = ? AND joined_at >= ? AND joined_at < ?',
    guildId,
    cohortFrom,
    cohortTo,
  );
  const retained = count(
    'SELECT COUNT(*) AS n FROM members WHERE guild_id = ? AND joined_at >= ? AND joined_at < ? AND (left_at IS NULL OR left_at < joined_at) AND verified_at IS NOT NULL',
    guildId,
    cohortFrom,
    cohortTo,
  );
  const fromDay = new Date(from).toISOString().slice(0, 10);
  const toDay = new Date(to).toISOString().slice(0, 10);
  const activeMembers = count(
    'SELECT COUNT(DISTINCT user_id) AS n FROM user_activity WHERE guild_id = ? AND day >= ? AND day <= ?',
    guildId,
    fromDay,
    toDay,
  );
  const messages = count(
    'SELECT SUM(messages) AS n FROM daily_stats WHERE guild_id = ? AND day >= ? AND day <= ?',
    guildId,
    fromDay,
    toDay,
  );
  const sources = db
    .prepare(
      `SELECT COALESCE(i.label, m.invite_code, 'unknown') AS source, COUNT(*) AS joins,
              SUM(CASE WHEN (m.left_at IS NULL OR m.left_at < m.joined_at) AND m.verified_at IS NOT NULL THEN 1 ELSE 0 END) AS retained
       FROM members m LEFT JOIN invites i ON i.guild_id = m.guild_id AND i.code = m.invite_code
       WHERE m.guild_id = ? AND m.joined_at >= ? AND m.joined_at < ?
       GROUP BY source ORDER BY joins DESC LIMIT 8`,
    )
    .all(guildId, from, to) as { source: string; joins: number; retained: number }[];
  const bumps = count(
    'SELECT COUNT(*) AS n FROM bumps WHERE guild_id = ? AND bumped_at >= ? AND bumped_at < ?',
    guildId,
    from,
    to,
  );
  const memberAt = (day: string, dir: 'ASC' | 'DESC') =>
    (
      db
        .prepare(
          `SELECT member_count AS n FROM daily_stats WHERE guild_id = ? AND member_count IS NOT NULL AND day ${dir === 'ASC' ? '>=' : '<='} ? ORDER BY day ${dir} LIMIT 1`,
        )
        .get(guildId, day) as { n: number } | undefined
    )?.n ?? null;
  return {
    periodDays,
    from,
    to,
    joins,
    leaves,
    netGrowth: joins - leaves,
    verifications,
    verificationRate: joins ? verifications / joins : null,
    retention7d: cohort ? retained / cohort : null,
    retentionCohortSize: cohort,
    activeMembers,
    messages,
    topSources: sources.map((s) => ({ source: s.source, joins: s.joins, retained: s.retained ?? 0 })),
    bumps,
    memberCountStart: memberAt(fromDay, 'ASC'),
    memberCountEnd: memberAt(toDay, 'DESC'),
  };
}

export function pct(v: number | null): string {
  return v === null ? 'n/a' : `${Math.round(v * 100)}%`;
}

/** Next milestone crossed between previous and current member counts (if any), excluding ones already reached. */
export function crossedMilestones(
  prev: number,
  current: number,
  milestones: number[],
  reached: Set<number>,
): number[] {
  return milestones.filter((m) => prev < m && current >= m && !reached.has(m)).sort((a, b) => a - b);
}
