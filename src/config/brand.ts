/**
 * REBORN brand tokens. Single source of truth for colors, copy and voice.
 * Logo files are never generated here: place the official assets in /assets/brand (see docs/BRAND_ASSETS.md).
 */
export const BRAND = {
  name: 'REBORN',
  taglines: {
    primary: 'Every project deserves a second life.',
    secondary: 'Buy. Sell. Revive.',
  },
  x: { handle: '@RebornMarketApp', url: 'https://x.com/RebornMarketApp' },
  colors: {
    electricBlue: 0x0a66ff,
    cobaltBlue: 0x0b1fd6,
    black: 0x000000,
    white: 0xffffff,
  },
  /** Functional colors derived from the palette only (no random accents). */
  semantic: {
    primary: 0x0a66ff,
    secondary: 0x0b1fd6,
    neutral: 0x000000,
    // Warnings / danger use the same blue family with distinct copy; moderation embeds rely on titles, not color noise.
    danger: 0x0b1fd6,
  },
  footer: 'REBORN · Buy. Sell. Revive.',
} as const;

export const COMMUNITY_DISCLAIMER =
  'Community submission. Not reviewed, verified or endorsed by REBORN. REBORN never asks for seed phrases, private keys or wallet connections. Do your own due diligence.';
