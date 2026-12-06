# External bots: DISBOARD, Wick, Statbot and Discord AutoMod

REBORN uses a **hybrid architecture**: the in-house REBORN Community Bot plus a small set of well-known free bots, each
with one clear responsibility and the minimum permissions for it. None of them is given Administrator by REBORN.

## Research note (read first)

Facts in this document were checked in December 2026 against public sources listed at the end. The official sites of
DISBOARD, Wick and Statbot could not be fetched directly from the build environment, so plan details (free vs. paid
features) come from the bots' documentation pages as indexed by search engines and from third-party summaries.
**Before installing, confirm the current free features on each official site.** Nothing in REBORN depends on a paid tier.

## Responsibility matrix (no overlapping actions)

| Concern                                                                  | Owner                                   | Others                                                    |
| ------------------------------------------------------------------------ | --------------------------------------- | --------------------------------------------------------- |
| Keyword, scam phrase, slur, spam and mention blocks at send time         | Discord AutoMod (native)                | REBORN Bot does not duplicate these                       |
| Phishing / suspicious links, foreign invites, message floods, duplicates | REBORN Bot                              | Wick: leave its anti-spam/link modules **off**            |
| Warnings, timeouts, reports, tickets, false-positive review              | REBORN Bot                              | —                                                         |
| Join-rate raid detection + verification lockdown                         | REBORN Bot                              | Wick: anti-raid joingate **off** (avoid double actions)   |
| Anti-nuke (mass channel/role deletes, mass bans, rogue admin)            | Wick                                    | —                                                         |
| Analytics dashboards                                                     | Statbot                                 | REBORN Bot keeps privacy-light counts for its own reports |
| Server listing and bumps                                                 | DISBOARD (members run `/bump` manually) | REBORN Bot only detects bumps and sends opt-in reminders  |

REBORN Bot ignores messages from all bots and webhooks, so moderation can never loop between bots. Plain chat in
`#bump` is removed by REBORN Bot; DISBOARD responses stay.

## Roles and channels

| Bot      | REBORN role (applied automatically by REBORN Bot when the bot joins) | Channel access                                    |
| -------- | -------------------------------------------------------------------- | ------------------------------------------------- |
| DISBOARD | `Integration: DISBOARD`                                              | `#bump` only (read, send, embed)                  |
| Wick     | `Integration: Wick`                                                  | read community categories; write `#wick-log`      |
| Statbot  | `Integration: Statbot`                                               | read-only community categories (not TEAM/SYSTEMS) |

Each bot also receives its own Discord-managed role on invite. The scoped invite URLs below request only the permissions
listed here, so that managed role stays small. Technical channels live in **SYSTEMS — PRIVATE**: `#wick-log`,
`#bot-status`, `#automod-log`, `#bot-log`.

Notifications are minimized: third-party bots post only in their channel; REBORN Bot posts state **changes** in
`#bot-status` (never periodic noise).

## Installation links

Print scoped invite links (official Discord OAuth2 URLs with explicit permissions, never Administrator):

```bash
npm run invite-urls
```

The bot IDs are pre-filled (DISBOARD `302050872383242240`, Wick `536991182035746816`, Statbot `491769129318088714`).
On the consent screen, **check that the bot name and verified badge match** before authorizing. If an ID ever changes,
update it with `/config set key:externalBots.ids.<bot> value:<id>`.

Official websites (use them for dashboards and documentation):

- DISBOARD: <https://disboard.org> (dashboard: log in with Discord → Add server)
- Wick: <https://wickbot.com> · docs <https://docs.wickbot.com>
- Statbot: <https://statbot.net> · docs <https://docs.statbot.net>

Adding any bot requires **Manage Server** and the owner's/admin's authorization in the Discord client. This cannot and
must not be automated.

## DISBOARD — growth system

**Setup (owner, manual):**

1. Invite DISBOARD with the scoped URL. REBORN Bot assigns `Integration: DISBOARD` automatically.
2. On disboard.org → Dashboard → add the REBORN server and fill in the listing:
   - **Short description:** `Crypto-native marketplace to buy, sell and revive digital projects. Pre-launch community.`
   - **Description:** copy from `src/config/externalBots.ts` (`DISBOARD_LISTING.description`) or `/growth disboard`.
   - **Tags (priority order):** `web3`, `crypto`, `startup`, `marketplace`, `developers`, `indie-hackers`, `founders`,
     `saas`. Use as many as the form allows, in this order.
   - **Language:** English. **Category:** Community.
   - **Invite channel:** `#👋・welcome` (unverified visitors see START HERE first).
3. Do not buy DISBOARD Pro; it is not needed.

**How bumps work:** a member types `/bump` in `#🔔・bump`. DISBOARD's cooldown is 2 hours. Since the Pre-Launch
restructure the bump channel is visible only to members who opted in to **Bump Reminder** (plus staff and DISBOARD), so
it does not add to the core navigation. DISBOARD's own configuration (listing, invite channel) is unaffected: the
channel keeps its Discord id.

**What REBORN Bot does (and does not do):**

- Detects DISBOARD's success reply (author must be the configured DISBOARD ID, so nobody can fake a bump), records it
  (time, who bumped, from the interaction metadata Discord attaches), and confirms with the next-available time.
- After 2 hours posts one reminder in `#bump`, pinging **only** the opt-in `Bump Reminder` role (toggle in
  `#choose-roles` or the button in `#bump`). Superseded bumps never trigger reminders. Disable with
  `/config set key:growth.bumpReminders value:false`.
- Bump statistics: `/growth disboard` (7d / 30d / total, last bump, next available); weekly in `#growth-reports`.
- **Never** runs `/bump` itself, never uses user accounts or self-bots, and gives no rewards for bumping.

DISBOARD has no public API for bump history; statistics come from the bump confirmations seen in the server.

## Invite source analytics

- REBORN Bot snapshots invite use counters and attributes each join to the invite whose counter moved. This needs the
  optional **Manage Server** runtime permission (Discord only exposes invite counters to it).
- `/growth campaign label:x-bio` creates a permanent labeled invite (e.g. X bio, website, partner) so sources are
  measurable. `/growth invites` shows uses, tracked joins and retained (verified, still present) members per invite.
- **Limitations (Discord API):** Discord does not tell bots which invite a member used. Attribution is inferred and
  can be ambiguous when two members join at the same moment; joins via Server Discovery and some integrations are
  "unknown"; vanity URL joins are attributed only if the guild has a vanity URL and its counter moves. Reports label
  these cases.

## Wick — additional protection (anti-nuke)

1. Invite Wick with the scoped URL (`View Audit Log`, `Manage Roles`, `Manage Channels`, `Manage Webhooks`, `Kick`,
   `Ban`, `Moderate Members`, `Manage Messages`, basic read/send). Wick's own FAQ suggests Administrator when it reports
   missing permissions. REBORN does **not** grant it automatically: the owner may decide to after reviewing Wick's
   documentation and the risk (Administrator bypasses every channel restriction). REBORN Bot posts a one-time warning in
   `#bot-status` if any integrated bot has Administrator.
2. Role position: Wick can only act on roles below its own. Drag Wick's managed role directly **below** the bot owner's
   highest role and above staff roles so anti-nuke can stop a compromised staff account.
3. In Wick's dashboard enable the free **anti-nuke** protections and set the log channel to `#wick-log`.
   Keep Wick's anti-spam, anti-link and joingate modules **off** (owned by AutoMod / REBORN Bot).
4. Whitelist (trusted) in Wick: the owner and REBORN Bot, so builder runs are not seen as a nuke. Run large builder
   changes when Wick is configured to tolerate them, or temporarily pause anti-nuke during `apply`.

## Statbot — analytics

1. Invite Statbot with the scoped URL (read-only). REBORN Bot assigns `Integration: Statbot`, which can read community
   categories but **not** TEAM/SYSTEMS channels.
2. Open the dashboard on statbot.net. Use the free statistics; REBORN does not use the Statbot API (Premium).
3. REBORN Bot's own `/growth report` and weekly reports remain the source for joins, verification rate, 7-day retention,
   invite sources and bumps (counts only, no message content stored).

## Discord AutoMod

Configured by the Server Builder (5 rules, see `docs/SERVER_STRUCTURE.md`): wallet/support scam phrases (regex, with an
allow list for safety advice like "never share your seed phrase"), harmful-language presets (sexual content, slurs),
spam, mention spam with raid protection, and staff impersonation in profiles. Alerts go to `#automod-log`. Platform
limits: 6 keyword rules, 1 each of spam / preset / mention / profile; 10 regex patterns per rule. If an unmanaged rule
already occupies a singleton slot, the builder leaves it untouched and tells you how to hand it over.

## Monitoring and emergency procedures

`/bots` shows presence, integration role and Administrator status. The bot checks every 5 minutes and posts **changes**
to `#bot-status`. With `ENABLE_PRESENCE_INTENT=true` (and Presence Intent enabled in the portal) online/offline status is
tracked too; otherwise "present in server" is the signal (Discord does not expose other bots' uptime without presences).

| Outage                  | Impact                               | What to do                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DISBOARD down / removed | No listing bumps                     | Nothing breaks; reminders stop because no bumps are detected. Promote via X (@RebornMarketApp) and campaign invites. Re-invite with the scoped URL if removed.                                                                                                 |
| Wick down / removed     | No anti-nuke layer                   | AutoMod and REBORN Bot keep running. Limit Administrator holders, keep 2FA on, review the audit log. During an active attack: `/config set key:verification.raidLockdown value:true`, remove compromised accounts' roles, then contact Discord Trust & Safety. |
| Statbot down            | Dashboard gaps                       | `/growth report` and weekly reports continue from REBORN's database. Statbot cannot backfill the gap.                                                                                                                                                          |
| AutoMod rules deleted   | Fewer edge filters                   | Run `plan` → the builder recreates them. REBORN Bot link/spam protection is independent.                                                                                                                                                                       |
| REBORN Bot down         | Verification, tickets, reports pause | Docker/systemd restart it automatically. Check `/healthz`, `docker compose logs bot`. AutoMod keeps filtering.                                                                                                                                                 |

**Unapproved bots:** if anyone adds a bot that is not in the registry, REBORN Bot alerts `#bot-status` and `#mod-queue`
with who added it (when View Audit Log is granted) and whether it holds high-risk permissions.

## Sources

- DISBOARD bump cooldown (2 hours) and Pro accelerated bumps: <https://disboard.org/en/pro>, <https://laernos.gitbook.io/ps-moderator-guide/systems/disboard-bump>
- Wick features and FAQ (Administrator suggestion): <https://docs.wickbot.com/intro/features>, <https://docs.wickbot.com/faq>
- Wick bot ID: <https://discordbotlist.com/bots/536991182035746816>
- Statbot free vs. premium (third-party summaries): <https://peakbot.pro/blog/statbot-vs-serverstats-discord-analytics-bot-2026>
- Discord AutoMod API: <https://discord.com/developers/docs/resources/auto-moderation>
- Discord invites API: <https://discord.com/developers/docs/resources/invite>
