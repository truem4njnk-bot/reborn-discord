import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../src/bot/config.js';
import { analyzeUrl, extractInvites, extractUrls, hostOf } from '../../src/bot/lib/links.js';

const policy = defaultConfig().moderation.links;

describe('link analysis', () => {
  it('extracts urls and bare domains', () => {
    expect(extractUrls('see https://github.com/x and www.example.com, also scam.xyz/claim.')).toEqual([
      'https://github.com/x',
      'www.example.com',
      'scam.xyz/claim',
    ]);
    expect(hostOf('https://WWW.Example.com/path')).toBe('example.com');
  });

  it('extracts discord invites in all common forms', () => {
    expect(
      extractInvites(
        'join discord.gg/abc123 or https://discord.com/invite/XyZ-9 and discordapp.com/invite/q1',
      ),
    ).toEqual(['abc123', 'xyz-9', 'q1']);
  });

  it.each([
    ['https://discord-nitro-gift.com/claim', 'block'],
    ['https://dlscord.gg/free', 'block'],
    ['https://metamask-io.support/verify', 'block'],
    ['https://steamcommunlty.com/gift', 'block'],
    ['http://192.168.0.1/login', 'block'],
    ['https://xn--discrd-wxa.com', 'block'],
    ['https://bit.ly/3abc', 'block'],
    ['https://free-airdrop.xyz', 'block'],
    ['https://claim-wallet-reward.site', 'suspicious'],
    ['https://rebornmarket.app.verify-wallet.top', 'block'],
  ])('flags %s as %s', (url, verdict) => {
    expect(analyzeUrl(url, policy).verdict).toBe(verdict);
  });

  it.each([
    'https://github.com/reborn/app',
    'https://x.com/RebornMarketApp',
    'https://discord.com/channels/1/2/3',
    'https://docs.example.org/guide',
    'https://opensea.io/collection/foo',
    'https://app.uniswap.org',
  ])('allows %s (false-positive protection)', (url) => {
    expect(analyzeUrl(url, policy).verdict).toBe('allow');
  });

  it('honours allow and block lists', () => {
    expect(analyzeUrl('https://bit.ly/x', { ...policy, allowedDomains: ['bit.ly'] }).verdict).toBe('allow');
    expect(analyzeUrl('https://good.com', { ...policy, blockedDomains: ['good.com'] }).verdict).toBe('block');
  });
});
