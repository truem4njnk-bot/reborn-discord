/**
 * Discord API limits checked at plan time, so that a request Discord would reject is reported as a blocking plan
 * error instead of failing halfway through `apply`. Values from the Discord developer documentation (API v10).
 */

export const LIMITS = {
  message: { content: 2000, embeds: 10, embedTotal: 6000 },
  embed: { title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, footer: 2048 },
  components: { rows: 5, buttonsPerRow: 5, label: 80, customId: 100, selectOptions: 25, optionText: 100 },
  automod: {
    name: 100,
    keywords: 1000,
    keywordLength: 60,
    regexPatterns: 10,
    regexLength: 260,
    allowList: 100,
    allowListPresets: 1000,
    exemptRoles: 20,
    exemptChannels: 50,
    customMessage: 150,
    mentionLimit: 50,
    timeoutSeconds: 2_419_200,
  },
  channel: { name: 100, overwrites: 100, perCategory: 50 },
} as const;

const len = (v: unknown) => (typeof v === 'string' ? v.length : 0);

export function messageLimitErrors(key: string, body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const e = (msg: string) => errors.push(`${key}: ${msg}`);
  const L = LIMITS;
  if (len(body.content) > L.message.content) e(`content exceeds ${L.message.content} characters`);
  const embeds = (body.embeds as Record<string, unknown>[] | undefined) ?? [];
  if (embeds.length > L.message.embeds) e(`more than ${L.message.embeds} embeds`);
  let total = 0;
  embeds.forEach((embed, i) => {
    const fields = (embed.fields as { name: string; value: string }[] | undefined) ?? [];
    const footer = (embed.footer as { text?: string } | undefined)?.text;
    if (len(embed.title) > L.embed.title) e(`embed ${i} title exceeds ${L.embed.title}`);
    if (len(embed.description) > L.embed.description)
      e(`embed ${i} description exceeds ${L.embed.description}`);
    if (fields.length > L.embed.fields) e(`embed ${i} has more than ${L.embed.fields} fields`);
    for (const f of fields) {
      if (!f.name || !f.value) e(`embed ${i} field with empty name or value`);
      if (len(f.name) > L.embed.fieldName) e(`embed ${i} field name "${f.name.slice(0, 30)}" too long`);
      if (len(f.value) > L.embed.fieldValue) e(`embed ${i} field "${f.name.slice(0, 30)}" value too long`);
    }
    if (len(footer) > L.embed.footer) e(`embed ${i} footer too long`);
    total +=
      len(embed.title) +
      len(embed.description) +
      len(footer) +
      fields.reduce((n, f) => n + len(f.name) + len(f.value), 0);
  });
  if (total > L.message.embedTotal) e(`embeds total ${total} characters (limit ${L.message.embedTotal})`);

  const rows = (body.components as { components: Record<string, unknown>[] }[] | undefined) ?? [];
  if (rows.length > L.components.rows) e(`more than ${L.components.rows} component rows`);
  const ids = new Set<string>();
  for (const row of rows) {
    const items = row.components;
    const select = items.find((c) => c.type === 3);
    if (select && items.length > 1) e('a select menu must be alone in its row');
    if (!select && items.length > L.components.buttonsPerRow)
      e(`more than ${L.components.buttonsPerRow} buttons in a row`);
    for (const c of items) {
      const id = c.custom_id as string | undefined;
      if (id) {
        if (id.length > L.components.customId) e(`custom_id "${id.slice(0, 30)}" too long`);
        if (ids.has(id)) e(`duplicate custom_id "${id}"`);
        ids.add(id);
      }
      if (len(c.label) > L.components.label) e(`component label too long`);
      const options =
        (c.options as { label: string; value: string; description?: string }[] | undefined) ?? [];
      if (c.type === 3) {
        if (!options.length || options.length > L.components.selectOptions)
          e(`select menu needs 1–${L.components.selectOptions} options`);
        const max = (c.max_values as number | undefined) ?? 1;
        if (max > options.length) e('select max_values exceeds the number of options');
        for (const o of options)
          if ([o.label, o.value, o.description].some((t) => len(t) > L.components.optionText))
            e(`select option "${o.label.slice(0, 30)}" text too long`);
      }
    }
  }
  return errors;
}

export function autoModLimitErrors(key: string, body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const e = (msg: string) => errors.push(`${key}: ${msg}`);
  const A = LIMITS.automod;
  const meta = (body.trigger_metadata as Record<string, unknown> | undefined) ?? {};
  const list = (k: string) => (meta[k] as string[] | undefined) ?? [];
  if (len(body.name) > A.name) e('rule name too long');
  if (list('keyword_filter').length > A.keywords) e(`more than ${A.keywords} keywords`);
  if (list('keyword_filter').some((k) => k.length > A.keywordLength))
    e(`keyword longer than ${A.keywordLength}`);
  if (list('regex_patterns').length > A.regexPatterns) e(`more than ${A.regexPatterns} regex patterns`);
  if (list('regex_patterns').some((r) => r.length > A.regexLength)) e(`regex longer than ${A.regexLength}`);
  const allowMax = body.trigger_type === 4 ? A.allowListPresets : A.allowList;
  if (list('allow_list').length > allowMax) e(`allow_list longer than ${allowMax}`);
  if (list('allow_list').some((k) => k.length > A.keywordLength))
    e(`allow_list entry longer than ${A.keywordLength}`);
  if (typeof meta.mention_total_limit === 'number' && meta.mention_total_limit > A.mentionLimit)
    e(`mention_total_limit above ${A.mentionLimit}`);
  if (((body.exempt_roles as unknown[]) ?? []).length > A.exemptRoles)
    e(`more than ${A.exemptRoles} exempt roles`);
  if (((body.exempt_channels as unknown[]) ?? []).length > A.exemptChannels)
    e(`more than ${A.exemptChannels} exempt channels`);
  for (const action of (body.actions as { type: number; metadata?: Record<string, unknown> }[]) ?? []) {
    if (len(action.metadata?.custom_message) > A.customMessage)
      e(`custom_message longer than ${A.customMessage}`);
    const d = action.metadata?.duration_seconds;
    if (typeof d === 'number' && (d < 1 || d > A.timeoutSeconds)) e('timeout duration out of range');
    // Timeout actions are accepted only on keyword and mention-spam rules; block_interaction only on profile rules.
    if (action.type === 3 && ![1, 5].includes(body.trigger_type as number))
      e('timeout action is only allowed on keyword and mention-spam rules');
    if (action.type === 4 && body.trigger_type !== 6)
      e('block_interaction is only allowed on member profile rules');
  }
  return errors;
}
