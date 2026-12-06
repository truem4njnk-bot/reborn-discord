import { describe, expect, it } from 'vitest';
import { messageBody, mergeOverwrites } from '../../src/builder/desired.js';
import { mentionResolver } from '../../src/builder/planner.js';
import { BLUEPRINT, blueprintForStage, validateBlueprint } from '../../src/config/blueprint/index.js';
import { DANGEROUS_PERMS } from '../../src/config/blueprint/roles.js';
import { CID } from '../../src/config/customIds.js';
import { BUILD_PERMS, RUNTIME_ALL } from '../../src/config/permissions.js';

describe('blueprint', () => {
  it('is structurally valid', () => {
    expect(validateBlueprint(BLUEPRINT)).toEqual([]);
  });

  it('contains every required category and channel', () => {
    const pre = blueprintForStage('prelaunch');
    const live = pre.categories.filter((c) => !c.archived).map((c) => c.name);
    expect(live).toEqual([
      'START HERE',
      'COMMUNITY',
      'BUILDERS & MARKETPLACE',
      'SUPPORT',
      'VOICE',
      'TEAM — PRIVATE',
      'SYSTEMS — PRIVATE',
      'ARCHIVE',
    ]);
    const byCategory = (key: string) =>
      pre.channels.filter((c) => c.category === key && !c.archived && c.key !== 'bump').map((c) => c.name);
    expect(byCategory('cat_start')).toEqual([
      '👋・welcome',
      '📜・rules',
      '📢・announcements',
      '🎭・choose-roles',
    ]);
    expect(byCategory('cat_community')).toEqual(['💬・general', '👤・introductions', '🌐・web3-talk']);
    expect(byCategory('cat_builders')).toEqual(['🚀・project-showcase', '🤝・networking', '♻️・marketplace']);
    expect(byCategory('cat_support')).toEqual(['💡・feedback', '🎫・support']);
    expect(byCategory('cat_voice')).toEqual(['🔊 Community Lounge']);
    for (const n of ['wick-log', 'bot-status', 'mod-log', 'ticket-log', 'automod-log', '🔔・bump'])
      expect(pre.channels.map((c) => c.name)).toContain(n);
  });

  it('contains every required role', () => {
    const roles = BLUEPRINT.roles.map((r) => r.name);
    for (const r of [
      'Founder',
      'REBORN Team',
      'Administrator',
      'Moderator',
      'Community Manager',
      'REBORN Bot',
      'Early Supporter',
      'Verified Member',
      'Founder / Builder',
      'Developer',
      'Buyer',
      'Seller',
      'Community Member',
      'Bump Reminder',
    ])
      expect(roles).toContain(r);
  });

  it('never gives interest/notification/status roles dangerous permissions', () => {
    for (const r of BLUEPRINT.roles.filter((x) => ['interest', 'notification', 'status'].includes(x.kind)))
      expect(r.permissions.filter((p) => DANGEROUS_PERMS.includes(p))).toEqual([]);
    expect(BLUEPRINT.roles.some((r) => r.permissions.includes('Administrator'))).toBe(false);
  });

  it('keeps pre-launch lean and stages additive', () => {
    const pre = blueprintForStage('prelaunch');
    const launch = blueprintForStage('launch');
    const scale = blueprintForStage('scale');
    expect(pre.channels.length).toBeLessThan(launch.channels.length);
    expect(launch.channels.length).toBeLessThan(scale.channels.length);
    expect(pre.channels.find((c) => c.key === 'services_hiring')).toBeUndefined();
    for (const c of pre.channels) expect(launch.channels.map((x) => x.key)).toContain(c.key);
  });

  it('uses forums for structured content', () => {
    for (const key of ['showcase', 'networking', 'marketplace', 'feedback']) {
      const forum = BLUEPRINT.channels.find((c) => c.key === key);
      expect(forum?.kind).toBe('forum');
      expect(forum?.archived).toBeFalsy();
    }
    const tags = (key: string) =>
      BLUEPRINT.channels.find((c) => c.key === key)!.forum!.tags.map((t) => t.name);
    for (const t of ['Find a Cofounder', 'Looking for Developers', 'Collaboration', 'Build in Public'])
      expect(tags('networking')).toContain(t);
    for (const t of ['Selling', 'Buying', 'Project Revival', 'Discussion'])
      expect(tags('marketplace')).toContain(t);
    for (const t of ['Feature Request', 'Bug Report', 'Suggestion']) expect(tags('feedback')).toContain(t);
    // Structured listing types can only be applied by REBORN Bot and staff.
    const market = BLUEPRINT.channels.find((c) => c.key === 'marketplace')!.forum!;
    for (const t of ['Selling', 'Buying', 'Project Revival'])
      expect(market.tags.find((x) => x.name === t)?.moderated).toBe(true);
    expect(market.tags.find((x) => x.name === 'Discussion')?.moderated).toBeFalsy();
    expect(market.requireTag).toBe(true);
  });

  it('merges overwrites with channel-level precedence', () => {
    const merged = mergeOverwrites(
      [
        { target: '@everyone', deny: ['ViewChannel'] },
        { target: 'role:verified', allow: ['ViewChannel', 'SendMessages'] },
      ],
      [{ target: 'role:verified', deny: ['SendMessages'] }],
    );
    expect(merged.find((o) => o.target === 'role:verified')).toEqual({
      target: 'role:verified',
      allow: ['ViewChannel'],
      deny: ['SendMessages'],
    });
  });

  it('renders panels within Discord limits and with known custom IDs', () => {
    const known = new Set(Object.values(CID));
    for (const stage of ['prelaunch', 'launch', 'scale'] as const) {
      const bp = blueprintForStage(stage);
      for (const m of bp.messages) {
        const body = messageBody(m.build(mentionResolver(stage, new Map(), new Map(), bp)));
        expect(body.allowed_mentions).toEqual({ parse: [] });
        for (const e of body.embeds as {
          title?: string;
          description?: string;
          fields?: { name: string; value: string }[];
        }[]) {
          expect((e.title ?? '').length).toBeLessThanOrEqual(256);
          expect((e.description ?? '').length).toBeLessThanOrEqual(4096);
          expect((e.fields ?? []).length).toBeLessThanOrEqual(25);
          for (const f of e.fields ?? []) expect(f.value.length).toBeLessThanOrEqual(1024);
        }
        for (const row of body.components as { components: { custom_id?: string }[] }[])
          for (const c of row.components)
            if (c.custom_id)
              expect(known.has(c.custom_id.split(':').slice(0, 2).join(':') as never)).toBe(true);
      }
    }
  });

  it('keeps the runtime profile strictly smaller than the build profile and free of Administrator', () => {
    expect(RUNTIME_ALL).not.toContain('Administrator');
    expect(BUILD_PERMS).not.toContain('Administrator');
    expect(RUNTIME_ALL.length).toBeLessThan(BUILD_PERMS.length);
  });

  it('limits emoji usage in channel names and copy (design system)', () => {
    const emoji = /\p{Extended_Pictographic}/gu;
    const fancy = /[\u{1D400}-\u{1D7FF}\u{FF01}-\u{FF5E}]/u; // mathematical alphanumerics, full-width letters
    for (const c of BLUEPRINT.categories) expect(c.name.match(emoji)).toBeNull();
    const privateCats = new Set(['cat_team', 'cat_systems', 'cat_archive', 'cat_marketplace']);
    for (const c of BLUEPRINT.channels) {
      expect(fancy.test(c.name)).toBe(false);
      const count = c.name.match(emoji)?.length ?? 0;
      if (privateCats.has(c.category)) expect(count).toBe(0);
      else expect(count).toBe(1);
    }
  });
});
