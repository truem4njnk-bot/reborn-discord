/** Minimal message shape so detection can be unit tested without discord.js objects. */
export interface BumpCandidate {
  authorId: string;
  content: string;
  embeds: { description?: string | null; title?: string | null }[];
  interactionUserId?: string | null;
  interactionName?: string | null;
}

/**
 * DISBOARD answers a successful /bump with an embed whose description starts with "Bump done!" (localized variants
 * exist, so the command name is used as a secondary signal). Failed bumps ("Please wait another N minutes") are
 * ignored. Only messages authored by the configured DISBOARD user ID are considered: nobody can spoof a bump.
 */
export function detectBump(
  msg: BumpCandidate,
  disboardId: string,
): { success: boolean; userId: string | null } {
  if (msg.authorId !== disboardId) return { success: false, userId: null };
  const text = [msg.content, ...msg.embeds.flatMap((e) => [e.title ?? '', e.description ?? ''])]
    .join('\n')
    .toLowerCase();
  if (/please wait|wait another|minutes until|cooldown/.test(text)) return { success: false, userId: null };
  const success =
    /bump done|bumped|server bumped|bump effectué|bump erfolgreich|bump realizado/.test(text) ||
    (msg.interactionName === 'bump' && /thumbsup|:\+1:|👍|check it out/.test(text));
  return { success, userId: success ? (msg.interactionUserId ?? null) : null };
}
