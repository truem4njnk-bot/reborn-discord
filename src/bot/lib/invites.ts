export interface InviteSnapshot {
  code: string;
  uses: number;
  inviterId?: string | null;
  maxUses?: number | null;
}

/**
 * Attributes a join by comparing invite use counts before and after. Discord does not tell bots which invite was used,
 * so this is inference: ambiguous when several invites were used between snapshots, unknown for vanity URL (unless its
 * counter moved), Server Discovery and some app integrations.
 */
export function attributeJoin(
  before: Map<string, InviteSnapshot>,
  after: InviteSnapshot[],
  vanity?: { before: number; after: number },
): {
  code: string | null;
  source: 'invite' | 'vanity' | 'unknown';
  ambiguous: boolean;
  inviterId?: string | null;
} {
  const increased = after.filter((inv) => inv.uses > (before.get(inv.code)?.uses ?? 0));
  // Invites that disappeared after reaching max uses were most likely consumed by this join.
  const vanished = [...before.values()].filter(
    (b) => !after.some((a) => a.code === b.code) && b.maxUses && b.uses + 1 >= b.maxUses,
  );
  const candidates = [...increased, ...vanished];
  if (candidates.length === 1) {
    const c = candidates[0]!;
    return { code: c.code, source: 'invite', ambiguous: false, inviterId: c.inviterId ?? null };
  }
  if (vanity && vanity.after > vanity.before && candidates.length === 0)
    return { code: 'vanity', source: 'vanity', ambiguous: false };
  if (candidates.length > 1) {
    const c = candidates[0]!;
    return { code: c.code, source: 'invite', ambiguous: true, inviterId: c.inviterId ?? null };
  }
  return { code: null, source: 'unknown', ambiguous: false };
}
