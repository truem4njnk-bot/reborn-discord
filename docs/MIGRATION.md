# Pre-Launch restructure — production migration guide

This guide migrates the live REBORN server from the original layout (9 categories, 40 channels) to the minimal
Pre-Launch layout: **13 channels for a verified member, 3 before verification**. It reuses existing channels (same
Discord ids, history, invites and bot settings), hides retired channels in a read-only archive and deletes nothing.

Everything below was verified only against the mocked Discord API in the test suite (`tests/integration/migration.test.ts`
builds the original layout, adds Discord's two default Polish channels and categories, migrates, checks ids,
visibility, panels, idempotency and a full rollback). **It has not been run against the real server.** The owner
approves the dry run before anything changes.

## 1. Old and new structure

| Old (verified member view)                                                        | New                                                                                | How                                                                                                                                                      |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| START HERE: welcome, rules, announcements, getting-started, choose-roles          | START HERE: 👋・welcome, 📜・rules, 📢・announcements, 🎭・choose-roles            | renamed; getting-started → archived (content moved into the choose-roles panel)                                                                          |
| REBORN: about-reborn, roadmap, development-updates, feature-requests, feedback    | —                                                                                  | category reused as **ARCHIVE**; about + roadmap now in the welcome panel; updates in announcements; feature requests + feedback merged into 💡・feedback |
| COMMUNITY: general, introductions, web3-talk, off-topic, bump                     | COMMUNITY: 💬・general, 👤・introductions, 🌐・web3-talk (+ 🔔・bump, opt-in only) | renamed; off-topic archived; bump visible only with Bump Reminder                                                                                        |
| BUILDERS HUB: build-in-public, project-showcase, find-a-cofounder, developer-talk | **BUILDERS & MARKETPLACE**: 🚀・project-showcase, 🤝・networking, ♻️・marketplace  | category renamed; find-a-cofounder → networking (tags); build-in-public, developer-talk archived                                                         |
| MARKETPLACE: marketplace-discussion, project-revival                              | —                                                                                  | project-revival → ♻️・marketplace (one forum, tags); marketplace-discussion archived; empty category hidden as "LEGACY — EMPTY"                          |
| SUPPORT: faq, support-tickets, report-a-scam                                      | SUPPORT: 💡・feedback, 🎫・support                                                 | support-tickets → 🎫・support (tickets + scam report + FAQ buttons); faq, report-a-scam archived                                                         |
| EVENTS & VOICE: events, Lounge, Builders Room                                     | **VOICE**: 🔊 Community Lounge                                                     | category renamed; events archived (events go to announcements + Discord Events); Builders Room archived                                                  |
| TEAM — PRIVATE, SYSTEMS — PRIVATE                                                 | unchanged                                                                          | all log channels kept: wick-log, bot-status, mod-log, ticket-log, automod-log, member-log, bot-log                                                       |

Full generated reference: [`SERVER_STRUCTURE.md`](SERVER_STRUCTURE.md).

### Visible channels per member group

| Group                               | Before                  | After (Pre-Launch)                                             |
| ----------------------------------- | ----------------------- | -------------------------------------------------------------- |
| New member (unverified)             | 3 (+2 Discord defaults) | 3 (+2 Discord defaults until you opt in to archiving them, §6) |
| Verified member                     | 27                      | **13**                                                         |
| Verified + Bump Reminder            | 27                      | 14                                                             |
| Moderator / Administrator / Founder | 40 (+ defaults)         | 27 active + 13 archived = 40                                   |

Later stages add only: Public Launch → 🔊 Coworking (14); Scale → 🎤・ama-sessions, 💼・services-and-hiring,
🎙️ Town Hall (17). The old launch-stage forums (sell-a-project, looking-to-buy) are replaced by tags in ♻️・marketplace.

## 2. Consolidated functionality

| Function                              | Before                                                        | After                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| About REBORN, roadmap                 | #about-reborn, #roadmap                                       | Embeds in the welcome panel (one message, Verify button at the bottom)                                            |
| Getting started                       | #getting-started                                              | First embed of the choose-roles panel                                                                             |
| Development updates                   | #development-updates                                          | 📢・announcements (`/announce`, default target)                                                                   |
| Events                                | #events                                                       | 📢・announcements + native Discord Events (`/event`, `/ama create`)                                               |
| Feature requests, feedback            | 2 forums                                                      | 💡・feedback: tags Feature Request, Bug Report, Suggestion; status tags (team only); `/suggest` posts with voting |
| Cofounders, build logs                | #find-a-cofounder, #build-in-public                           | 🤝・networking: tags Find a Cofounder, Looking for Developers, Collaboration, Build in Public; `/cofounder`       |
| Selling, buying, revivals, discussion | #marketplace-discussion, #project-revival (+ 2 launch forums) | ♻️・marketplace: tags Selling, Buying, Project Revival (bot/staff only, via `/listing`), Discussion (members)     |
| FAQ, tickets, scam reports            | #faq, #support-tickets, #report-a-scam                        | 🎫・support: one panel with ticket menu, **Report a scam** and **FAQ** buttons; "Report message" app unchanged    |
| Off-topic                             | #off-topic                                                    | not needed at Pre-Launch (archived)                                                                               |
| Bump                                  | public #bump                                                  | 🔔・bump, visible only to Bump Reminder members, staff and DISBOARD                                               |

Forums require a tag on every post. Selling / Buying / Project Revival are **moderated tags**: members cannot apply
them, so a member cannot publish an unstructured "offer"; structured listings come only from `/listing` (with the
existing anti-scam gate and the "not a verified REBORN offer" disclaimer). `/listing sell` and `/listing buy` open at
Public Launch; `/listing revive` works now.

## 3. What is kept, moved and hidden

**Kept (same Discord id, renamed only):** welcome, rules, announcements, choose-roles, general, introductions,
web3-talk, bump, project-showcase, Lounge → Community Lounge, all TEAM and SYSTEMS channels.

**Reused under a new purpose (same id, history and existing posts kept):**
find-a-cofounder → 🤝・networking, project-revival → ♻️・marketplace (moved), feedback → 💡・feedback (moved to SUPPORT),
support-tickets → 🎫・support (existing ticket threads stay), categories BUILDERS HUB → BUILDERS & MARKETPLACE,
EVENTS & VOICE → VOICE, REBORN → ARCHIVE.

**Hidden in ARCHIVE (read-only, staff only, nothing deleted):** getting-started, about-reborn, roadmap,
development-updates, feature-requests, off-topic, build-in-public, developer-talk, marketplace-discussion, faq,
report-a-scam, events, Builders Room. Old panels in these channels stay as history; their buttons keep working
(tested). Votes on old suggestions in feature-requests keep working; `/suggestion status` still updates them.

**Hidden empty category:** MARKETPLACE → "LEGACY — EMPTY". You may delete it by hand once you confirm it is empty.

**Not changed:** roles and role ids, permissions and hierarchy, the SQLite database and all member data, backups,
invites (they point to channel ids, which do not change), DISBOARD / Wick / Statbot configuration and their channels
(wick-log keeps its id; Wick still logs there), AutoMod rules, all 30 commands.

Forum tag changes: networking, marketplace and feedback get new tag sets. Discord removes deleted tags from existing
posts (posts themselves stay). Expected to affect only a handful of pre-launch posts.

## 4. Migration plan (from the simulation)

53 operations: **0 channel/category creations, 0 deletions, 0 role changes**; 31 channel updates (renames, topics,
permissions, forum tags), 11 single-channel category moves, 1 bulk position update (positions only — the parent_id fix
stays in force), 5 panel edits in place, 5 re-keys (database only). Your real plan may differ slightly if the server
was edited by hand; the dry-run report lists every line and an "Anti-nuke impact (Wick)" table.

## 5. Wick anti-nuke: safe procedure

Wick watches channel and role changes per actor and can punish bursts (for example by removing the actor's roles or
quarantining it). REBORN never disables Wick, never bypasses it and never adds itself to a permanent whitelist.

**What makes this migration low-risk for Wick:** no channel or role is created or deleted. The remaining actions are
channel updates and moves, which Wick's anti-nuke limits may or may not count depending on your Wick configuration.

**Option A — recommended: no Wick change, slow apply.**

1. In Wick's dashboard, look up the anti-nuke limits that apply to bots (actions per time window). Do not change them.
2. Apply with a pause between changes: `--throttle 4000` (one change every 4 seconds, about 3–4 minutes in total). If
   your Wick limit for channel updates is stricter (for example 5 per minute), use `--throttle 15000`.
3. Watch `#wick-log` during the run.

**If Wick acts on REBORN Bot during the run:** the run stops at the failing operation (Discord returns 403); nothing is
lost. Restore the bot's roles as described in Wick's documentation (release from quarantine / give back the REBORN Bot
role), then continue: run `plan` again — it contains only the remaining work — review, and apply with a larger
`--throttle`.

**Option B — temporary administrative window (only if Option A is blocked).**

1. Note the exact current Wick settings (screenshot the anti-nuke page and the trusted/whitelist list).
2. Add REBORN Bot to Wick's trusted list **temporarily**, or raise only the channel-update limit, for at most 30 minutes.
3. Run the apply (still with `--throttle 2000`).
4. Restore protection immediately afterwards: remove REBORN Bot from the trusted list / set the limit back to the
   noted value, and compare with the screenshot.
5. Post in `#mod-log` who opened and closed the window and when.

**Permissions:** if you hardened REBORN Bot to the runtime profile after the first build, the dry run reports
"Bot role is missing permissions required to build". Temporarily re-invite with the build URL (`npm run invite-urls`)
or grant the listed permissions to the bot role, migrate, then reduce again (INSTALL.md §11). A role-permission change
done by the owner is normally not punished by Wick, but check `#wick-log`.

## 6. Discord default channels (proposal, nothing automatic)

The server still has the two categories and two channels Discord created with it (Polish client: "Kanały tekstowe" /
"ogólny" and "Kanały głosowe" / "Ogólny"). They are not managed by the builder and are **visible to everyone**,
including unverified visitors. The dry run lists them under "Proposals". Recommended:

1. Check that nothing important is in them.
2. Archive them (moved into ARCHIVE and hidden; categories hidden; nothing deleted):
   `plan --archive-defaults`, review, `apply --archive-defaults --confirm <hash>`.
3. Later, if you want, delete the two empty default categories by hand in Discord. The builder never deletes them.

## 7. Commands

Replace `<hash>` with the plan hash printed by the dry run, and `<runId>` with the id printed by apply.

### Docker Compose (Linux server)

```bash
cd /opt/reborn-discord && git fetch origin && git checkout claude/community-structure-redesign
```

```bash
docker compose build
```

```bash
docker compose run --rm --entrypoint node builder --disable-warning=ExperimentalWarning dist/scripts/backupDb.js
```

```bash
docker compose run --rm builder backup
```

```bash
docker compose run --rm builder plan --stage prelaunch
```

Open the report in `reports/` and review every line, the Proposals and the Anti-nuke table. Then:

```bash
docker compose stop bot
```

```bash
docker compose run --rm builder apply --stage prelaunch --throttle 4000 --confirm <hash>
```

```bash
docker compose run --rm deploy-commands
```

```bash
docker compose up -d bot
```

```bash
docker compose run --rm builder plan --stage prelaunch
```

The last dry run must show **No changes**. Optional, after review: archive the Discord defaults (§6):

```bash
docker compose run --rm builder plan --stage prelaunch --archive-defaults
```

```bash
docker compose run --rm builder apply --stage prelaunch --archive-defaults --throttle 4000 --confirm <hash>
```

### Windows CMD (Docker Desktop)

The same Compose commands work in CMD from the repository folder:

```bat
cd /d C:\reborn-discord
git fetch origin
git checkout claude/community-structure-redesign
docker compose build
docker compose run --rm --entrypoint node builder --disable-warning=ExperimentalWarning dist/scripts/backupDb.js
docker compose run --rm builder backup
docker compose run --rm builder plan --stage prelaunch
```

After reviewing the report:

```bat
docker compose stop bot
docker compose run --rm builder apply --stage prelaunch --throttle 4000 --confirm <hash>
docker compose run --rm deploy-commands
docker compose up -d bot
docker compose run --rm builder plan --stage prelaunch
```

### Windows CMD (Node.js 22, without Docker)

```bat
cd /d C:\reborn-discord
git fetch origin
git checkout claude/community-structure-redesign
npm ci
npm run build
npm run db:backup
npm run builder -- backup
npm run builder -- plan --stage prelaunch
```

Stop the running bot window (Ctrl+C), then:

```bat
xcopy data backups\pre-restructure-data\ /E /I /Y
npm run builder -- apply --stage prelaunch --throttle 4000 --confirm <hash>
npm run deploy-commands
npm run bot
```

In a second CMD window, confirm the result:

```bat
cd /d C:\reborn-discord
npm run builder -- plan --stage prelaunch
```

`npm run builder -- …` needs the `--` so npm passes the options to the builder.

## 8. Rollback

The apply step journals every change. Rolling back restores names, topics, permissions, categories, positions, panel
contents and the database keys, in reverse order. It never deletes channels (none were created).

1. Stop the bot: `docker compose stop bot` (or Ctrl+C).
2. Preview: `docker compose run --rm builder rollback <runId>` (Node: `npm run builder -- rollback <runId>`).
3. Execute: add `--yes`.
4. Return the code to the previous version, rebuild and re-register commands:
   `git checkout main`, then `docker compose build && docker compose run --rm deploy-commands && docker compose up -d bot`
   (Node: `npm ci && npm run build && npm run deploy-commands && npm run bot`).
5. Check: `plan --stage prelaunch` with the old code shows No changes.

If the default channels were archived in a separate run, roll that run back too (its own `<runId>`). Last resort: stop
the bot and restore `data/` from `backups/pre-restructure-data` (Windows) or the database backup file
(`backups/reborn-db-*.sqlite` → `data/reborn.db`, remove `reborn.db-wal` / `reborn.db-shm`). The guild configuration
backup (`backups/guild-…-pre-apply-….json`) documents the exact previous state.

## 9. Post-migration checks

Use a second Discord account without roles (or ask a trusted member).

1. **Unverified:** sees only 👋・welcome, 📜・rules, 📢・announcements (plus the Discord defaults until §6). The
   welcome message shows Welcome, About REBORN, Roadmap and a **Verify** button. Verification works.
2. **Verified:** sees exactly 13 channels. 🎭・choose-roles shows Getting Started and the role menu; interests and
   Event Alerts toggle work. **Bump Reminder** makes 🔔・bump appear; toggling it off hides it again.
3. **Support:** choose a ticket type → modal → a private thread opens; **reply inside the thread** (now allowed);
   staff can claim and close; a transcript appears in `#ticket-log`. **Report a scam** opens the report form; **FAQ**
   shows the FAQ privately.
4. **Marketplace:** creating a post requires a tag; Selling / Buying / Project Revival are not selectable for members.
   `/listing revive` posts with the Project Revival tag; `/listing sell` explains that selling opens at launch.
5. **Feedback:** `/suggest` creates a post with the Suggestion tag and vote buttons; `/suggestion status` sets a status
   tag. Members can open Feature Request / Bug Report posts.
6. **Networking:** `/cofounder` posts with the Find a Cofounder tag; members can open Build in Public posts.
7. **Announcements and events:** `/announce` (default target announcements), `/event` and `/ama create` post in
   📢・announcements and create Discord Events.
8. **Health:** `/health` lists no missing resources; `/bots` shows DISBOARD, Wick and Statbot with their integration
   roles; `#wick-log` still receives Wick logs; `/bump` works in 🔔・bump; Statbot's dashboard still updates.
9. **Invites:** Server Settings → Invites shows the same invites; a test join via your main invite lands in welcome.
10. **Native Discord settings to review by hand:** Server Settings → Onboarding / Server Guide (if you use them): remove
    references to archived channels. Community → Overview: rules and updates channels are unchanged.
11. **Builder:** `plan --stage prelaunch` → No changes.
