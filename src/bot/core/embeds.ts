import { EmbedBuilder } from 'discord.js';
import { BRAND } from '../../config/brand.js';

export function brandEmbed(title?: string, description?: string): EmbedBuilder {
  const e = new EmbedBuilder().setColor(BRAND.colors.electricBlue).setFooter({ text: BRAND.footer });
  if (title) e.setTitle(title);
  if (description) e.setDescription(description);
  return e;
}

export function noticeEmbed(title: string, description?: string): EmbedBuilder {
  const e = new EmbedBuilder().setColor(BRAND.colors.cobaltBlue).setTitle(title);
  if (description) e.setDescription(description);
  return e;
}

export function logEmbed(title: string, fields: [string, string][] = [], description?: string): EmbedBuilder {
  const e = new EmbedBuilder().setColor(BRAND.colors.cobaltBlue).setTitle(title).setTimestamp(new Date());
  if (description) e.setDescription(truncate(description, 4000));
  for (const [name, value] of fields.slice(0, 25))
    e.addFields({ name: truncate(name, 256), value: truncate(value || '—', 1024) });
  return e;
}

export function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** Removes mention syntax so user text can never ping anyone when echoed. */
export function sanitize(s: string): string {
  return s.replace(/@(everyone|here)/gi, '@​$1').replace(/<@[!&]?\d+>/g, '[mention]');
}
