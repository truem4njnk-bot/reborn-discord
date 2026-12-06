/**
 * Link analysis for anti-phishing. Heuristics are deliberately explainable: every verdict carries a reason that is
 * shown to moderators, so false positives can be reviewed and allow-listed quickly.
 */

export interface LinkVerdict {
  url: string;
  host: string;
  verdict: 'allow' | 'suspicious' | 'block';
  reason: string;
}

const URL_RE =
  /\b((?:https?:\/\/|www\.)[^\s<>()"'`]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|xyz|app|co|me|ru|tk|top|click|link|live|site|online|info|biz|cc|su|pw|shop|store|fun|zip|mov)(?:\/[^\s<>()"'`]*)?)/gi;

export const INVITE_RE =
  /(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|invite\.gg|discord\.me|discord\.io|discord\.li)\/([a-z0-9-]{2,32})/gi;

export const SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'ow.ly',
  'tiny.cc',
  'rebrand.ly',
  'buff.ly',
  'shorte.st',
  'adf.ly',
  'linktr.ee',
  'bitly.com',
  'v.gd',
  'lnkd.in',
]);

/** Brands commonly impersonated in crypto/Discord phishing. */
const PROTECTED_BRANDS = [
  'discord',
  'reborn',
  'rebornmarket',
  'steam',
  'steamcommunity',
  'metamask',
  'opensea',
  'phantom',
  'uniswap',
  'coinbase',
  'binance',
  'ledger',
  'trezor',
  'walletconnect',
  'blur',
  'magiceden',
  'rabby',
  'trustwallet',
  'github',
];

/** Official domains of protected brands: exact or subdomain match is fine. */
const OFFICIAL_DOMAINS = [
  'discord.com',
  'discord.gg',
  'discordapp.com',
  'discordapp.net',
  'discord.media',
  'steampowered.com',
  'steamcommunity.com',
  'metamask.io',
  'opensea.io',
  'phantom.app',
  'phantom.com',
  'uniswap.org',
  'app.uniswap.org',
  'coinbase.com',
  'binance.com',
  'ledger.com',
  'trezor.io',
  'walletconnect.com',
  'walletconnect.network',
  'blur.io',
  'magiceden.io',
  'rabby.io',
  'trustwallet.com',
  'github.com',
  'githubusercontent.com',
  'github.io',
  'x.com',
  'twitter.com',
];

const RISKY_TLDS = new Set([
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'top',
  'click',
  'link',
  'xyz',
  'ru',
  'su',
  'pw',
  'zip',
  'mov',
  'icu',
  'cyou',
  'rest',
  'lat',
  'sbs',
]);

const PHISHING_WORDS = [
  'airdrop',
  'claim',
  'mint',
  'giveaway',
  'nitro',
  'gift',
  'verify',
  'wallet',
  'connect',
  'drainer',
  'reward',
  'free',
  'support',
  'validate',
  'sync',
  'restore',
  'recovery',
];

export function extractUrls(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(URL_RE)) found.add(m[0].replace(/[.,;:!?)\]]+$/, ''));
  return [...found];
}

export function extractInvites(text: string): string[] {
  return [...text.matchAll(INVITE_RE)].map((m) => m[1]!.toLowerCase());
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/\.$/, '');
  } catch {
    return null;
  }
}

export function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Damerau-free Levenshtein, small strings only. */
export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return dp[a.length]![b.length]!;
}

const HOMOGLYPHS: Record<string, string> = {
  '0': 'o',
  '1': 'l',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};

export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/rn/g, 'm')
    .split('')
    .map((c) => HOMOGLYPHS[c] ?? c)
    .join('')
    .replace(/[^a-z]/g, '');
}

export interface LinkPolicy {
  allowedDomains: string[];
  blockedDomains: string[];
  blockShorteners: boolean;
}

export function analyzeUrl(url: string, policy: LinkPolicy): LinkVerdict {
  const host = hostOf(url);
  if (!host) return { url, host: '', verdict: 'suspicious', reason: 'Malformed URL' };
  if (policy.blockedDomains.some((d) => domainMatches(host, d)))
    return { url, host, verdict: 'block', reason: 'Domain is on the block list' };
  if (policy.allowedDomains.some((d) => domainMatches(host, d)))
    return { url, host, verdict: 'allow', reason: 'Allow-listed domain' };
  if (OFFICIAL_DOMAINS.some((d) => domainMatches(host, d)))
    return { url, host, verdict: 'allow', reason: 'Official domain' };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':'))
    return { url, host, verdict: 'block', reason: 'Raw IP address link' };
  if (host.split('.').some((l) => l.startsWith('xn--')))
    return { url, host, verdict: 'block', reason: 'Punycode (look-alike characters) domain' };
  if (/@/.test(url.replace(/^https?:\/\//i, '').split('/')[0] ?? ''))
    return { url, host, verdict: 'block', reason: 'Credentials-style URL obfuscation' };

  const labels = host.split('.');
  const tld = labels.at(-1) ?? '';
  const registrable = labels.slice(-2).join('.');
  if (policy.blockShorteners && SHORTENERS.has(registrable))
    return { url, host, verdict: 'block', reason: 'URL shortener hides the destination' };

  // Look-alike detection on every label and on the hyphen-split pieces (e.g. "discord-gift.com", "dlscord.gg").
  const pieces = labels.slice(0, -1).flatMap((l) => [l, ...l.split('-')]);
  for (const piece of pieces) {
    const norm = normalizeLabel(piece);
    if (norm.length < 4) continue;
    for (const brand of PROTECTED_BRANDS) {
      if (norm === brand)
        return { url, host, verdict: 'block', reason: `Uses the "${brand}" name on an unofficial domain` };
      const d = editDistance(norm, brand);
      if (brand.length >= 5 && d > 0 && d <= (brand.length >= 8 ? 2 : 1))
        return { url, host, verdict: 'block', reason: `Look-alike of "${brand}"` };
    }
    for (const brand of PROTECTED_BRANDS)
      if (brand.length >= 6 && norm.includes(brand) && norm !== brand)
        return {
          url,
          host,
          verdict: 'block',
          reason: `Contains the "${brand}" name on an unofficial domain`,
        };
  }
  const lower = url.toLowerCase();
  const words = PHISHING_WORDS.filter((w) => lower.includes(w));
  if (RISKY_TLDS.has(tld) && words.length >= 1)
    return {
      url,
      host,
      verdict: 'block',
      reason: `High-risk TLD .${tld} with phishing keywords (${words.join(', ')})`,
    };
  if (words.length >= 2)
    return { url, host, verdict: 'suspicious', reason: `Phishing keywords in URL (${words.join(', ')})` };
  if (RISKY_TLDS.has(tld)) return { url, host, verdict: 'suspicious', reason: `High-risk TLD .${tld}` };
  return { url, host, verdict: 'allow', reason: 'No risk indicators' };
}
