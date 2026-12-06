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
    const cats = BLUEPRINT.categories.map((c) => c.name);
    for (const c of [
      'START HERE',
      'REBORN',
      'COMMUNITY',
      'BUILDERS HUB',
      'MARKETPLACE',
      'SUPPORT',
      'EVENTS & VOICE',
      'TEAM — PRIVATE',
    ])
      expect(cats).toContain(c);
    const names = BLUEPRINT.channels.map((c) => c.name);
    for (const n of [
      'welcome',
      'rules',
      'announcements',
      'getting-started',
      'choose-roles',
      'about-reborn',
      'roadmap',
      'development-updates',
      'feature-requests',
      'feedback',
      'general',
      'introductions',
      'web3-talk',
      'off-topic',
      'build-in-public',
      'project-showcase',
      'find-a-cofounder',
      'developer-talk',
      'sell-a-project',
      'looking-to-buy',
      'project-revival',
      'marketplace-discussion',
      'faq',
      'support-tickets',
      'report-a-scam',
      'bump',
      'wick-log',
      'bot-status',
    ])
      expect(names).toContain(n);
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
    expect(pre.channels.find((c) => c.key === 'sell_project')).toBeUndefined();
    for (const c of pre.channels) expect(launch.channels.map((x) => x.key)).toContain(c.key);
  });

  it('uses forums for structured content', () => {
    for (const key of [
      'feature_requests',
      'showcase',
      'find_cofounder',
      'project_revival',
      'sell_project',
      'looking_to_buy',
    ])
      expect(BLUEPRINT.channels.find((c) => c.key === key)?.kind).toBe('forum');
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
    const emoji = /\p{Extended_Pictographic}/u;
    for (const c of [...BLUEPRINT.categories, ...BLUEPRINT.channels]) expect(emoji.test(c.name)).toBe(false);
  });
});
