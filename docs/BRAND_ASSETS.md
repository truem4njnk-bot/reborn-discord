# Brand assets and design system

## Principles

Premium minimalism, Swiss graphic design, modern Web3, professional startup. In practice:

- **Color:** only the official palette. Electric Blue `#0A66FF` (primary, embeds), Cobalt Blue `#0B1FD6` (notices, logs),
  Black `#000000`, White `#FFFFFF` (Founder role). Role tints are derived from Electric Blue (`#3D85FF`, `#6EA3FF`,
  `#A8C8FF`). Interest and notification roles have no color, so the member list stays calm.
- **Typography:** Discord's native font only. No decorative Unicode fonts (they break screen readers and search).
- **Naming:** public channels carry one subtle emoji and the `・` separator, then a lowercase-hyphenated name
  (`💬・general`); voice rooms are `🔊 Title Case` (`🔊 Community Lounge`); categories are uppercase without emoji
  (`BUILDERS & MARKETPLACE`); private, log and archived channels have no emoji (`mod-log`). One emoji per channel at
  most, never decorative Unicode letters or separators. Enforced by `tests/unit/blueprint.test.ts`.
- **Copy:** short, factual, English. No hype words, no countdowns, no fake urgency. Every panel says what to do next.
- **Embeds:** one title, one short description, structured fields, `REBORN · Buy. Sell. Revive.` footer.

## Using the official logo

1. Put the official files in `assets/brand/` (see `assets/brand/README.md`).
2. Server icon: Server Settings → Overview → Upload Image.
3. Bot avatar and banner: Developer Portal → your application → Bot → Icon / Banner.
4. Optional: Server Settings → Server Profile (banner, traits) and Community → Server Guide.

To use the logo in embeds (e.g. as a thumbnail), host the official file at a stable HTTPS URL you control and add
`thumbnail: 'https://…/icon.png'` to the relevant entry in `src/config/blueprint/content.ts`. The builder detects the
content change and updates the pinned panels on the next `plan` / `apply`.
