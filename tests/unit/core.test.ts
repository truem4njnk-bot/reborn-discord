import { describe, expect, it } from 'vitest';
import { ConfigService, defaultConfig, flattenConfig } from '../../src/bot/config.js';
import { sanitize } from '../../src/bot/core/embeds.js';
import { assertFuture, parseStartTime } from '../../src/bot/lib/time.js';
import { renderTranscript } from '../../src/bot/lib/transcript.js';
import { openDb } from '../../src/core/db.js';
import { EnvError, loadEnv } from '../../src/core/env.js';
import { scrubSecrets } from '../../src/core/logger.js';

const validEnv = {
  DISCORD_TOKEN: 'MTAwMDAwMDAwMDAwMDAwMDAw.GabcDE.abcdefghijklmnopqrstuvwxyz0123456789AB',
  DISCORD_CLIENT_ID: '100000000000000000',
  DISCORD_GUILD_ID: '200000000000000000',
};

describe('environment', () => {
  it('validates and applies defaults', () => {
    const env = loadEnv(validEnv);
    expect(env.HEALTH_PORT).toBe(8080);
    expect(env.ENABLE_PRESENCE_INTENT).toBe(false);
  });
  it('rejects invalid values without echoing secrets', () => {
    try {
      loadEnv({ ...validEnv, DISCORD_TOKEN: 'short-secret-value', DISCORD_GUILD_ID: 'abc' });
      throw new Error('should fail');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      expect((err as Error).message).not.toContain('short-secret-value');
      expect((err as Error).message).toContain('DISCORD_GUILD_ID');
    }
  });
});

describe('secret scrubbing', () => {
  it('redacts discord tokens from strings', () => {
    expect(scrubSecrets(`token=${validEnv.DISCORD_TOKEN} end`)).toBe('token=[REDACTED_TOKEN] end');
  });
});

describe('guild config', () => {
  it('has safe defaults', () => {
    const cfg = defaultConfig();
    expect(cfg.moderation.warnThresholdForTimeout).toBeGreaterThan(1);
    expect(cfg.verification.raidLockdown).toBe(false);
    expect(flattenConfig(cfg).length).toBeGreaterThan(20);
  });
  it('sets values with validation and coercion', () => {
    const svc = new ConfigService(openDb(':memory:'));
    svc.setPath('g', 'moderation.timeoutMinutes', '30');
    expect(svc.get('g').moderation.timeoutMinutes).toBe(30);
    svc.setPath('g', 'verification.raidLockdown', 'on');
    expect(svc.get('g').verification.raidLockdown).toBe(true);
    svc.setPath('g', 'moderation.links.allowedDomains', 'example.com, foo.io');
    expect(svc.get('g').moderation.links.allowedDomains).toEqual(['example.com', 'foo.io']);
    expect(() => svc.setPath('g', 'moderation.timeoutMinutes', '-5')).toThrow();
    expect(() => svc.setPath('g', 'moderation.links.allowedDomains', 'not a domain')).toThrow();
    expect(() => svc.setPath('g', 'nope.key', '1')).toThrow(/Unknown key/);
    expect(() => svc.setPath('g', '__proto__.x', '1')).toThrow();
    expect(svc.get('g').moderation.timeoutMinutes).toBe(30);
  });
});

describe('time parsing', () => {
  const now = Date.UTC(2026, 11, 6, 12);
  it('parses relative, ISO and unix', () => {
    expect(parseStartTime('in 2h', now)).toBe(now + 7_200_000);
    expect(parseStartTime('90m', now)).toBe(now + 5_400_000);
    expect(parseStartTime('2026-12-10 18:00', now)).toBe(Date.UTC(2026, 11, 10, 18));
    expect(parseStartTime('1796000000', now)).toBe(1_796_000_000_000);
    expect(() => parseStartTime('tomorrow-ish', now)).toThrow();
    expect(() => assertFuture(now - 1, now)).toThrow();
  });
});

describe('sanitize & transcript', () => {
  it('neutralizes mass mentions', () => {
    expect(sanitize('hi @everyone <@123456789012345678> <@&123456789012345678>')).toBe(
      'hi @​everyone [mention] [mention]',
    );
  });
  it('renders a plain-text transcript', () => {
    const t = renderTranscript({ ticketId: 7, subject: 'Help', type: 'General', opener: 'u' }, [
      {
        authorTag: 'u#0',
        authorId: '1',
        createdAt: 0,
        content: 'line1\nline2',
        attachments: ['https://cdn/x.png'],
        embeds: 1,
      },
    ]);
    expect(t).toContain('ticket #7');
    expect(t).toContain('  line2');
    expect(t).toContain('[attachment] https://cdn/x.png');
  });
});
