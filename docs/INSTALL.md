# Installation guide (step by step, for beginners)

This guide takes you from zero to a running REBORN server on a free Linux machine. Expect about 60–90 minutes the
first time. Every command is meant to be copied exactly.

> **Golden rules**
>
> 1. The bot token is a password. It only ever goes into the `.env` file on your server.
> 2. Nothing changes on Discord until you have read a dry-run report and approved its exact plan hash.
> 3. The bot never needs Administrator.

> **Already running the original layout?** Do not follow this guide again. Use [MIGRATION.md](MIGRATION.md) to move
> the live server to the Pre-Launch structure without recreating anything.

---

## 1. Create the Discord application

1. Open <https://discord.com/developers/applications> and click **New Application**. Name it `REBORN`.
2. **General Information** → copy the **Application ID**. You will need it as `DISCORD_CLIENT_ID`.
3. **Bot** tab:
   - Upload the official avatar (see `docs/BRAND_ASSETS.md`).
   - Turn **Public Bot** **off** (only you can add it to servers).
   - Under **Privileged Gateway Intents** enable **Server Members Intent** and **Message Content Intent**.
     (Presence Intent only if you set `ENABLE_PRESENCE_INTENT=true` later.)
   - Leave **Requires OAuth2 Code Grant** off.
4. Do **not** copy the token yet. We do that directly on the server in step 5.

## 2. Prepare the Discord server

1. Create the server (or use the existing one). You must be the **owner**.
2. User Settings → Advanced → enable **Developer Mode**.
3. Right-click the server icon → **Copy Server ID** (`DISCORD_GUILD_ID`). Right-click yourself → **Copy User ID**
   (`OWNER_USER_ID`, optional).
4. Strongly recommended: enable two-factor authentication on your Discord account (User Settings → My Account).

## 3. Get a free Linux server (Oracle Cloud Always Free)

1. Create an account at <https://www.oracle.com/cloud/free/> (a card is requested for identity verification; Always
   Free resources are not charged).
2. Create a Compute instance: image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (Ampere, ARM) with 1 OCPU / 6 GB RAM
   (well inside Always Free), or the AMD micro shape. Download the SSH key when asked.
3. No inbound ports need to be opened: the bot only makes outbound connections. Keep the default security list
   (SSH only).
4. Connect: `ssh -i your-key.key ubuntu@<public-ip>`.

Any other Linux machine (a VPS, a Raspberry Pi 4/5, a home server) works the same way.

## 4. Install the software

Choose **Docker** (recommended) or **systemd** (plain Node.js). Both are free.

**Docker:**

```bash
sudo apt-get update && sudo apt-get install -y git docker.io docker-compose-v2
```

```bash
sudo usermod -aG docker $USER && newgrp docker
```

**systemd alternative (Node.js 22 LTS):**

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs git
```

Then download the project:

```bash
sudo mkdir -p /opt/reborn-discord && sudo chown $USER /opt/reborn-discord && git clone <your-repo-url> /opt/reborn-discord
```

```bash
cd /opt/reborn-discord
```

## 5. Add the token safely

1. Create the configuration file from the template and lock its permissions **before** writing any secret:

   ```bash
   cp .env.example .env && chmod 600 .env
   ```

2. In the Developer Portal → **Bot** → click **Reset Token**, confirm, and copy it. It is shown only once.
3. Open the file in the terminal editor (nothing is sent anywhere):

   ```bash
   nano .env
   ```

   Paste the token after `DISCORD_TOKEN=` (no quotes, no spaces). Fill `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` and
   optionally `OWNER_USER_ID`. Save with `Ctrl+O`, `Enter`, exit with `Ctrl+X`.

4. Verify that Git will never pick it up (prints `.env` if ignored):

   ```bash
   git check-ignore .env
   ```

5. Clear the clipboard / delete any note where the token was pasted.

**If the token ever leaks** (pasted in a chat, screenshot, commit): Developer Portal → Bot → **Reset Token**
immediately, update `.env`, restart the bot. The old token stops working instantly.

Never paste the token into Discord, issue trackers, AI chats or screenshots. The bot never prints it: logs are
scrubbed automatically.

## 6. Build and verify

**Docker:**

```bash
mkdir -p data backups reports && sudo chown -R 10001:10001 data backups reports
```

```bash
docker compose build
```

**systemd/Node.js:**

```bash
npm ci && npm run build && mkdir -p data backups reports
```

Optional full quality gate (Node.js, needs dev dependencies): `npm run verify`.

## 7. Invite the bot with build-phase permissions

Print the official invite URLs (they are computed from the blueprint, never with Administrator):

```bash
docker compose run --rm --entrypoint node builder --disable-warning=ExperimentalWarning dist/scripts/inviteUrls.js
```

(Node.js: `npm run invite-urls`.)

1. Open the **BUILD phase** URL, select the REBORN server, review the permission list, authorize.
2. Server Settings → **Roles**: drag the bot's role (named after the application, shown as "REBORN Bot" in the
   blueprint) to the **top** of the list. The builder can only create and order roles below its own role.

## 8. Dry run (read-only)

```bash
docker compose run --rm builder plan --stage prelaunch
```

(Node.js: `npm run builder -- plan --stage prelaunch`.)

This only **reads** the server. It writes a report to `reports/plan-prelaunch-<hash>.md` and prints the plan hash.
Read the report fully:

- **Blocking errors** must be fixed first (usually a missing permission or the bot role position).
- **Adoptions** list existing channels/roles with the same name that will be taken under management and updated.
- **Unmanaged objects** are never touched or deleted. Review their permissions manually.

## 9. Apply exactly the approved plan

```bash
docker compose run --rm builder apply --stage prelaunch --confirm <hash-from-the-report>
```

The builder recomputes the plan; if anything changed since your review, it refuses and asks for a new dry run. It takes
a configuration backup first (`backups/guild-…-pre-apply-….json`) and journals every step. Running `plan` again must
show **No changes**: the build is idempotent.

If something fails midway, the run stops. You can either **continue** or **undo** it.

**Continue a partially applied build (recommended for transient errors):** every role, category, channel, AutoMod rule
and panel created before the failure is already recorded in the database and is reused, never duplicated. Create a new
plan from the current server state, review it (it contains only the remaining work) and approve the new hash:

```bash
docker compose run --rm builder plan --stage prelaunch
```

```bash
docker compose run --rm builder apply --stage prelaunch --confirm <new-hash>
```

The stage is recorded only after a run succeeds, so repeating the same `--stage` is always allowed. Even if the database
were lost, existing objects are adopted by name and panels by title.

**Undo the partial run instead:**

```bash
docker compose run --rm builder rollback <runId>
```

(dry-run listing of the undo steps) and then add `--yes` to execute.

## 10. Register slash commands and start the bot

```bash
docker compose run --rm deploy-commands
```

```bash
docker compose up -d bot
```

Check: `docker compose ps` shows `healthy` after about a minute; `docker compose logs -f bot` shows `REBORN Bot ready`;
`#bot-status` shows "REBORN Bot online". In Discord run `/health`.

(systemd: see `docs/DEPLOYMENT.md`.)

## 11. Harden: reduce the bot to runtime permissions

After the build, the bot does not need build-phase rights (Kick, Ban, Manage Channels, Manage Webhooks…).

1. Server Settings → Roles → the bot role → Permissions: set exactly the **RUNTIME** list printed in step 7 (also
   in `docs/SERVER_STRUCTURE.md`). Manage Server is optional and only needed for invite tracking.
2. Optional: drag the bot role **below** Founder, REBORN Team, Administrator, Moderator and Community Manager. The bot
   then cannot touch staff roles at all; it still manages member roles below it. Future builder runs will report staff
   roles as "above the bot" and skip them (expected).
3. Run `/health`: "Missing required permissions: None" and "Permission profile: Least privilege".

When you later activate a new stage, temporarily give the bot Manage Channels and Manage Roles (or re-use the build URL),
run `plan`/`apply`, then reduce again.

## 12. Manual settings (not available through the Discord API)

These require the owner in the Discord client. They are listed in the order we recommend:

| Setting                          | Where                                        | Recommendation                                                                                                                                                                                                       |
| -------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server icon / banner             | Server Settings → Overview / Server Profile  | Official brand files only                                                                                                                                                                                            |
| 2FA requirement for moderators   | Server Settings → Safety Setup → Permissions | Enable (owner must have 2FA). The API can only change this with an owner token, which the bot never uses.                                                                                                            |
| DM / spam safety                 | Server Settings → Safety Setup               | Enable "Block words commonly flagged as spam", hide DMs from suspicious accounts, require verified email (already Medium)                                                                                            |
| Native Onboarding & Server Guide | Server Settings → Onboarding                 | Optional. REBORN uses its own verification gate; if you enable native onboarding, set Default Channels to START HERE channels only and do not grant community access through prompts (it would bypass verification). |
| Discovery, vanity URL            | Server Settings → Discovery / Overview       | Requires eligibility/boosts                                                                                                                                                                                          |
| Announcement following           | #announcements → Follow                      | Optional cross-posting into partner servers                                                                                                                                                                          |
| Owner-only audit                 | Server Settings → Roles                      | Keep Administrator holders to an absolute minimum (ideally only the owner)                                                                                                                                           |

## 13. Third-party bots

Follow `docs/EXTERNAL_BOTS.md` to add DISBOARD, Wick and Statbot with scoped permissions.

## 14. Activating the next stage

```bash
docker compose run --rm builder plan --stage launch
```

Review, then `apply --stage launch --confirm <hash>`. Or from Discord: `/setup stage` → review the attached report →
the owner presses **Apply plan**. Later: `--stage scale`. Stages only add channels and update panels; nothing is
deleted.
