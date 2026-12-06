import { describe, expect, it } from 'vitest';
import { desiredAutoMod, messageBody } from '../../src/builder/desired.js';
import { autoModLimitErrors, messageLimitErrors } from '../../src/builder/limits.js';
import { BLUEPRINT, blueprintForStage } from '../../src/config/blueprint/index.js';
import { STAGES } from '../../src/config/blueprint/types.js';

const resolver = {
  stage: 'scale' as const,
  channel: (k: string) => `<#${k}>`,
  role: (k: string) => `<@&${k}>`,
};

describe('Discord API limits', () => {
  it('every panel of every stage fits message, embed and component limits', () => {
    for (const stage of STAGES) {
      const bp = blueprintForStage(stage, BLUEPRINT);
      for (const m of bp.messages) {
        const body = messageBody(m.build({ ...resolver, stage }));
        expect(messageLimitErrors(m.key, body as unknown as Record<string, unknown>)).toEqual([]);
      }
    }
  });

  it('every AutoMod rule fits AutoMod limits', () => {
    for (const spec of BLUEPRINT.automod)
      expect(autoModLimitErrors(spec.key, desiredAutoMod(spec, 'automod_log'))).toEqual([]);
  });

  it('detects oversized and malformed messages', () => {
    const errors = messageLimitErrors('bad', {
      content: 'x'.repeat(2001),
      embeds: [
        { title: 't'.repeat(257), fields: Array.from({ length: 26 }, () => ({ name: 'n', value: 'v' })) },
      ],
      components: [
        {
          type: 1,
          components: Array.from({ length: 6 }, (_, i) => ({ type: 2, custom_id: `b:${i}`, label: 'x' })),
        },
        { type: 1, components: [{ type: 3, custom_id: 's', options: [], max_values: 2 }, { type: 2 }] },
      ],
    });
    const text = errors.join('\n');
    expect(text).toMatch(/content exceeds/);
    expect(text).toMatch(/title exceeds/);
    expect(text).toMatch(/more than 25 fields/);
    expect(text).toMatch(/more than 5 buttons/);
    expect(text).toMatch(/select menu must be alone/);
    expect(text).toMatch(/select menu needs/);
  });

  it('detects AutoMod rules Discord would reject', () => {
    const errors = autoModLimitErrors('bad', {
      name: 'x',
      trigger_type: 3,
      trigger_metadata: { regex_patterns: Array.from({ length: 11 }, () => 'a') },
      actions: [{ type: 3, metadata: { duration_seconds: 9_999_999 } }, { type: 4 }],
      exempt_roles: Array.from({ length: 21 }, (_, i) => String(i)),
    });
    const text = errors.join('\n');
    expect(text).toMatch(/more than 10 regex/);
    expect(text).toMatch(/timeout duration out of range/);
    expect(text).toMatch(/timeout action is only allowed/);
    expect(text).toMatch(/block_interaction is only allowed/);
    expect(text).toMatch(/more than 20 exempt roles/);
  });
});
