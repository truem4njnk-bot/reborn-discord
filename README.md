# REBORN — Official Discord Infrastructure

> Every project deserves a second life. **Buy. Sell. Revive.** · X: [@RebornMarketApp](https://x.com/RebornMarketApp)

Production code for the official REBORN Discord server (pre-launch). Two programs share one SQLite database:

- **Server Builder** — builds and maintains the whole server from a versioned blueprint: categories, text/voice/forum/
  stage channels, roles and colors, permission hierarchy, pinned panels, rules, Community settings and native AutoMod.
  Idempotent, dry-run first, plan-hash confirmation, automatic backup, change report and journal-based rollback. Three
  stages (Pre-Launch → Public Launch → Scale) activate additively without rebuilding.
- **Community Bot** — onboarding and verification, interest/notification roles, tickets with transcripts, moderation
  (anti-spam, anti-raid, anti-phishing, link/invite/mention filters, warnings, timeouts, reports, false-positive review),
  suggestions with voting, showcases, native polls, events, AMAs, early supporters, reputation, structured marketplace
  submissions (never presented as verified offers; no payments or crypto custody), growth analytics, DISBOARD bump
  tracking with opt-in reminders, and third-party bot monitoring.

Stack: Node.js 22 LTS, TypeScript, discord.js 14, `node:sqlite`, zod, pino, Vitest, ESLint, Prettier, Docker. No paid
APIs or bots.

## Quick start

```bash
npm ci && cp .env.example .env && chmod 600 .env
```

```bash
npm run verify
```

```bash
npm run builder -- plan --stage prelaunch
```

Follow **[docs/INSTALL.md](docs/INSTALL.md)** for the full, beginner-friendly procedure (token, invite, dry run, apply,
commands, hardening).

## Documentation

| Document                                        | Contents                                                                          |
| ----------------------------------------------- | --------------------------------------------------------------------------------- |
| [INSTALL.md](docs/INSTALL.md)                   | Step-by-step first install on a free Oracle Cloud VM                              |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md)             | Docker/systemd, health checks, backups, log rotation, updates                     |
| [SERVER_STRUCTURE.md](docs/SERVER_STRUCTURE.md) | Generated: every category, channel, role, permission and AutoMod rule per stage   |
| [EXTERNAL_BOTS.md](docs/EXTERNAL_BOTS.md)       | DISBOARD, Wick, Statbot, AutoMod: install links, setup, responsibilities, outages |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)         | Code layout, builder pipeline, data model                                         |
| [SECURITY.md](docs/SECURITY.md)                 | Threat model, token handling, least privilege, incident response                  |
| [BRAND_ASSETS.md](docs/BRAND_ASSETS.md)         | Using the original logo files                                                     |
| [MIGRATION.md](docs/MIGRATION.md)               | Pre-Launch restructure: migration of the live server, Wick, rollback, checks      |
| [REPORT.md](docs/REPORT.md)                     | Delivery report, test results, limitations                                        |

## Scripts

| Script                                                                       | Purpose                                                                    |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `npm run builder -- <plan\|apply\|backup\|runs\|rollback\|status\|validate>` | Server Builder CLI                                                         |
| `npm run bot`                                                                | Start the Community Bot (after `npm run build`)                            |
| `npm run deploy-commands`                                                    | Register slash commands for the guild                                      |
| `npm run invite-urls`                                                        | Print scoped OAuth2 invite links (build, runtime, third-party bots)        |
| `npm run verify`                                                             | Typecheck, lint, format check, tests, build, permission audit, secret scan |
| `npm run db:backup`                                                          | Consistent database backup                                                 |
| `npm run docs:structure`                                                     | Regenerate `docs/SERVER_STRUCTURE.md`                                      |
