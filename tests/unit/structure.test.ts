import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODULES } from '../../src/bot/modules/index.js';
import { messageBody } from '../../src/builder/desired.js';
import { mentionResolver } from '../../src/builder/planner.js';
import { PERSONAS, visibleChannels } from '../../src/builder/visibility.js';
import { BLUEPRINT, blueprintForStage } from '../../src/config/blueprint/index.js';
import type { Blueprint } from '../../src/config/blueprint/types.js';
import { BLUEPRINT_V1 } from '../fixtures/blueprint-v1/index.js';

const names = (list: { name: string }[]) => list.map((c) => c.name);

describe('channel visibility per member group (blueprint)', () => {
  it('shows 3 channels before verification and exactly 13 after, at Pre-Launch', () => {
    expect(names(visibleChannels('prelaunch', PERSONAS['New member (unverified)']!))).toEqual([
      '👋・welcome',
      '📜・rules',
      '📢・announcements',
    ]);
    const verified = visibleChannels('prelaunch', PERSONAS['Verified member']!, { includeArchived: true });
    expect(verified).toHaveLength(13);
    expect(verified.every((c) => !c.archived)).toBe(true);
  });

  it('interest roles never unlock channels; Bump Reminder unlocks only the bump channel', () => {
    const base = names(visibleChannels('prelaunch', ['verified']));
    expect(
      names(visibleChannels('prelaunch', ['verified', 'founder_builder', 'developer', 'buyer', 'seller'])),
    ).toEqual(base);
    const bump = names(visibleChannels('prelaunch', ['verified', 'bump_reminder']));
    expect(bump.filter((n) => !base.includes(n))).toEqual(['🔔・bump']);
    // Discord overwrites are additive, so the role alone would show the channel. REBORN Bot only grants Bump Reminder
    // to verified members (onboarding toggleNotification), so in practice it is always combined with Verified.
  });

  it('keeps TEAM, SYSTEMS and ARCHIVE invisible to members and visible to staff', () => {
    const bp = blueprintForStage('prelaunch');
    const privateKeys = new Set(['cat_team', 'cat_systems', 'cat_archive']);
    const privateChannels = bp.channels.filter((c) => privateKeys.has(c.category));
    for (const persona of ['New member (unverified)', 'Verified member', 'Verified + Bump Reminder']) {
      const visible = new Set(visibleChannels('prelaunch', PERSONAS[persona]!, { includeArchived: true }));
      for (const c of privateChannels) expect(visible.has(c)).toBe(false);
    }
    const admin = names(visibleChannels('prelaunch', PERSONAS.Administrator!, { includeArchived: true }));
    for (const n of ['wick-log', 'bot-status', 'mod-log', 'ticket-log', 'automod-log', 'mod-queue', 'faq'])
      expect(admin).toContain(n);
  });

  it('adds only a few channels per later stage', () => {
    const count = (s: 'prelaunch' | 'launch' | 'scale') => visibleChannels(s, ['verified']).length;
    expect([count('prelaunch'), count('launch'), count('scale')]).toEqual([13, 14, 17]);
  });
});

/** Literal channel keys used by the bot and the panels. */
function channelKeysInCode(): Set<string> {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) files.push(p);
    }
  };
  walk('src/bot');
  files.push('src/config/blueprint/content.ts');
  const keys = new Set<string>();
  const patterns = [
    /(?:requireChannelId|channelId)\(\s*ctx\s*,\s*'([a-z0-9_]+)'/g,
    /createForumPost\(\s*ctx\s*,\s*'([a-z0-9_]+)'/g,
    /\bm\.channel\('([a-z0-9_]+)'\)/g,
    /\bc\('([a-z0-9_]+)'\)/g,
    /CHANNEL\s*=\s*'([a-z0-9_]+)'/g,
  ];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const re of patterns) for (const m of text.matchAll(re)) keys.add(m[1]!);
  }
  return keys;
}

describe('code compatibility', () => {
  it('never references archived, removed or unknown channels', () => {
    const active = new Map(BLUEPRINT.channels.filter((c) => !c.archived).map((c) => [c.key, c]));
    const used = channelKeysInCode();
    expect(used.size).toBeGreaterThan(10);
    for (const key of used) expect(active.has(key), `channel key "${key}" used in code`).toBe(true);
    for (const required of ['support', 'marketplace', 'networking', 'feedback', 'announcements', 'bump'])
      expect(used).toContain(required);
  });

  it('keeps every log channel the bot writes to', () => {
    const keys = [
      'mod_log',
      'member_log',
      'ticket_log',
      'bot_log',
      'bot_status',
      'mod_queue',
      'growth_reports',
    ];
    for (const k of [...keys, 'private_feedback', 'wick_log', 'automod_log'])
      expect(BLUEPRINT.channels.find((c) => c.key === k && !c.archived)).toBeDefined();
  });

  it('has a handler for every button and select on current and previously posted panels', () => {
    const prefixes = MODULES.flatMap((m) => (m.components ?? []).map((c) => c.prefix));
    const handled = (id: string) => prefixes.some((p) => id === p || id.startsWith(`${p}:`));
    const check = (bp: Blueprint) => {
      for (const stage of ['prelaunch', 'launch', 'scale'] as const) {
        const staged = blueprintForStage(stage, bp);
        for (const m of staged.messages) {
          const body = messageBody(m.build(mentionResolver(stage, new Map(), new Map(), staged)));
          for (const row of body.components as { components: { custom_id?: string }[] }[])
            for (const c of row.components)
              if (c.custom_id) expect(handled(c.custom_id), `${m.key}: ${c.custom_id}`).toBe(true);
        }
      }
    };
    check(BLUEPRINT);
    check(BLUEPRINT_V1); // old panels stay in archived channels; their buttons must keep working
  });

  it('keeps all 30 application commands', () => {
    const commands = MODULES.flatMap((m) => [...(m.commands ?? []), ...(m.contextCommands ?? [])]);
    expect(commands).toHaveLength(30);
  });
});
