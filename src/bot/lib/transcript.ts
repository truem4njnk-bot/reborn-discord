export interface TranscriptMessage {
  authorTag: string;
  authorId: string;
  createdAt: number;
  content: string;
  attachments: string[];
  embeds: number;
}

/** Plain-text transcript: readable, greppable, safe (no HTML injection), small. */
export function renderTranscript(
  meta: { ticketId: number; subject: string; type: string; opener: string },
  msgs: TranscriptMessage[],
): string {
  const lines = [
    `REBORN ticket #${meta.ticketId} — ${meta.type}`,
    `Subject: ${meta.subject}`,
    `Opened by: ${meta.opener}`,
    `Exported: ${new Date().toISOString()}`,
    `Messages: ${msgs.length}`,
    '='.repeat(72),
  ];
  for (const m of msgs) {
    lines.push(`[${new Date(m.createdAt).toISOString()}] ${m.authorTag} (${m.authorId})`);
    if (m.content) lines.push(...m.content.split('\n').map((l) => `  ${l}`));
    for (const a of m.attachments) lines.push(`  [attachment] ${a}`);
    if (m.embeds) lines.push(`  [${m.embeds} embed(s)]`);
  }
  return lines.join('\n') + '\n';
}
