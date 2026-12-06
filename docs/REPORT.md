# Delivery report

Date: 2026-12-06 · Branch: `claude/jolly-hypatia-moi3wr`

## 1. What was built

- **Server Builder** (`src/builder`, CLI `npm run builder`): blueprint → plan → confirmed apply, with backup, journal,
  rollback, change report, stage management (prelaunch → launch → scale), Community enablement, AutoMod, pinned panels,
  role hierarchy. Never deletes pre-existing channels or roles.
- **Community Bot** (`src/bot`): 30 application commands (29 slash + 1 message context menu): `/verify /roles /warn
/warnings /unwarn /timeout /untimeout /report /ticket /suggest /suggestion /showcase /cofounder /poll /event /ama
/supporter /rep /feedback /listing /growth /bots /setup /config /announce /stats /health /backup /help` and
  "Report message".
- **Hybrid integrations**: DISBOARD (bump detection, opt-in reminders, statistics, listing copy), Wick (anti-nuke
  only, scoped permissions), Statbot (read-only analytics), native AutoMod (5 rules). Scoped invite URLs, integration
  roles, unknown-bot alerts, Administrator warnings, outage runbooks.
- **Growth**: invite attribution and campaign invites, retention, milestones, early supporters (first 500), weekly
  growth report, feedback channel. No artificial growth of any kind.
- **Operations**: Dockerfile (non-root, health check), Compose (hardened, log rotation), systemd units and timers,
  automated database backups, health endpoints, update and rollback guide, beginner install guide.

## 2. Server structure

9 categories, 18 roles; 40 channels at Pre-Launch, +3 at Public Launch, +4 at Scale (47 total). Full generated table
with per-channel access and AutoMod rules: [`SERVER_STRUCTURE.md`](SERVER_STRUCTURE.md).

## 3. Verification results (run in the build container)

| Check                                                                                         | Result                                                                                   |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| TypeScript (`tsc --noEmit`, strict)                                                           | passed                                                                                   |
| ESLint                                                                                        | passed, 0 problems                                                                       |
| Prettier                                                                                      | passed                                                                                   |
| Unit tests (6 files)                                                                          | 56 passed                                                                                |
| Integration tests with mocked Discord REST + gateway objects (3 files)                        | 31 passed                                                                                |
| **Total**                                                                                     | **87 / 87 passed**                                                                       |
| Build (`tsc -p tsconfig.build.json`)                                                          | passed                                                                                   |
| Permission audit                                                                              | passed — build profile 39 perms, runtime 20 perms, no Administrator, no escalation paths |
| Secret scan                                                                                   | passed                                                                                   |
| `npm audit`                                                                                   | 0 vulnerabilities                                                                        |
| Docker image build + smoke test (builder `validate`, env validation, non-root uid, DB backup) | passed                                                                                   |

Integration tests run the real builder against an in-memory HTTP implementation of the Discord REST API (idempotency,
adoption by name, plan-hash mismatch, Community prerequisites, AutoMod singletons, 429 rate limits, failure +
rollback, stage upgrades, prune safety).

## 4. Not tested / limitations

- **No real Discord server was available. Nothing was tested against a live guild or the live Discord API.** The first
  real run must be a dry run reviewed by the owner (see INSTALL.md).
- Discord features without bot API (manual steps in INSTALL.md §12): 2FA requirement for moderation, Safety Setup /
  DM-spam settings, native Onboarding questions (REBORN uses its own button/select onboarding instead), server
  icon/banner upload from brand files, Server Discovery, Server Guide.
- Invite attribution is inferred from use counters; simultaneous joins can be ambiguous; Discovery joins are unknown.
- DISBOARD has no public API: bump statistics only include bumps observed in `#bump`.
- Third-party bot uptime is visible only as "present"/"absent" unless Presence Intent is enabled.
- External bot research: official sites could not be fetched from the build environment; plan details were taken
  from bot documentation pages and third-party summaries (sources in EXTERNAL_BOTS.md). Verify current free features
  before installing.
- Third-party bots (DISBOARD, Wick, Statbot) must be added and configured by the owner in the Discord client and their
  dashboards; this is intentionally not automated.

## 5. First run (short)

1. Create the application, enable Server Members + Message Content intents, Reset Token → `.env` (mode 600).
2. `npm run invite-urls` → invite with the **build** URL, drag the bot's role to the top.
3. `npm run builder -- plan --stage prelaunch` → read `reports/plan-*.md`.
4. `npm run builder -- apply --confirm <hash>`.
5. `npm run deploy-commands`, start the bot, run `/health`.
6. Re-invite with the **runtime** URL (least privilege) and remove extra permissions from the bot role.

Full procedure: [INSTALL.md](INSTALL.md).

## 6. Hotfix 2026-12-06 — `channels.reorder` failed on the first real run

**Symptom.** The first real apply executed 71 of 89 operations and stopped at `channels.reorder` (`channels_order`)
with `Only one channel can have a parent_id modified at a time` (run `2026-12-06T14-42-45-343Z-a9fb8eb8`).

**Root cause.** `executor.ts` sent one bulk `PATCH /guilds/{id}/channels` containing `parent_id` and
`lock_permissions` for **every** blueprint channel, even when the category was already correct. Discord accepts
`parent_id` for at most one entry per bulk request and counts the field as a modification whether or not the value
changes. The in-memory test fake did not model this rule, so tests passed. The same bulk payload was also used by
rollback of `channels.reorder`.

**Fix.**

- Category changes are a separate `channel.move` operation: one `PATCH /channels/{id}` per channel, sent only when the
  live parent differs, journaled with the previous parent and reversible by rollback. `channel.update` no longer
  carries `parent_id`.
- `channels.reorder` sends positions only (`{ id, position }`); `RestGuildApi.setChannelPositions` strips any other
  field as a second safeguard. Only sort buckets whose live order differs are sent; a correct server gets no request.
  Before ordering it re-checks parents and moves strays individually (covers resumed runs and manual moves).
- Rollback restores parents one channel at a time, then positions; old journal entries with `parent_id` are handled.
- The test fake now rejects bulk updates with more than one `parent_id`, exactly like Discord. The previous code fails
  this test with the production error message; the fixed code passes.
- Plan-time Discord limit checks (`src/builder/limits.ts`): embed/message/component limits, AutoMod list and action
  limits, channels per category and name length are reported as blocking plan errors instead of failing mid-run.
- The CLI prints how to continue after a failed run.

**Continuing the failed production build.** No rollback is needed. Run `plan --stage prelaunch`: it reuses the 71
completed operations (no create or adopt operations for existing roles, categories or channels) and contains the
remaining work (channel ordering, AutoMod rules, panels, etc.). Review it and `apply --confirm <new hash>`.

**Other operations reviewed for similar constraints:** role bulk positions (only roles below the bot, never
`@everyone`), Community enablement (verification level and content filter set first; rules/updates channels exist),
announcement and stage channels (created only after Community), `safety_alerts_channel_id` (only with Community),
AutoMod singleton trigger types, forum tag limit (20), topic length — all already guarded; the remaining limits are
now checked at plan time.

**Tests:** 10 files, 96 tests passing (new: bulk payload regression, resume after failure at `channels.reorder`,
individual moves + rollback, partial reorder, legacy journal rollback, limit checks). Still verified only against the
mocked Discord API, not a live server.
