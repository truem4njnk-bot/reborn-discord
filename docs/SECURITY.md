# Security

## Threat model

| Threat                                | Mitigation                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bot token leak                        | Token only in `.env` (mode 600, git-ignored) or the systemd/Docker environment; never logged (pino redaction + token-pattern scrubbing); env validation reports key names only; `npm run audit:secrets` scans tracked files.                                                                                  |
| Over-privileged bot                   | Two permission profiles: **build** (granular, generated from the blueprint, never Administrator) and **runtime** (20 permissions, least privilege). `npm run audit:permissions` fails if Administrator or unexpected dangerous permissions appear.                                                            |
| Unauthorized command use              | Every command declares an access level checked server-side from the member's real Discord permissions (`interaction.memberPermissions`), not from role names. Owner-only actions (`/setup` apply) check `OWNER_USER_ID`/guild owner. Components re-check the level on click.                                  |
| Accidental destructive server changes | Builder is plan-first: dry run → report + plan hash → `apply --confirm <hash>` (rejected if the plan changed). Pre-apply JSON backup, journal-based rollback. Never deletes existing channels/roles; prune only removes objects the builder created and needs `--prune --allow-destructive`.                  |
| Scams / phishing                      | AutoMod regex rules for wallet/seed/"support DM" scams, link analysis (punycode, brand look-alikes, IP hosts, shorteners, risky TLDs), invite filtering, new-member link delay, impersonation profile rule. REBORN never asks for seed phrases, private keys or wallet connections; the rules and FAQ say so. |
| Raids and spam                        | Join-rate raid detector with automatic verification lockdown, account-age gate, flood/duplicate/mention detection, escalation warnings → timeout, AutoMod mention-raid protection.                                                                                                                            |
| False positives                       | Exemptions (roles, channels, staff), allow lists, "False positive" button that revokes the warning, removes the timeout and can allow-list the domain. All actions logged in `#mod-log`.                                                                                                                      |
| Mass-mention abuse via bot            | `allowedMentions` defaults to none; announcements need an explicit ping choice by an admin.                                                                                                                                                                                                                   |
| Rogue third-party bots                | Bots never get Administrator from REBORN; unknown bots trigger an alert; integration roles are scoped.                                                                                                                                                                                                        |
| Marketplace fraud                     | Submissions are labeled "Community submission — not verified by REBORN"; no payments, escrow or crypto custody; reputation and membership-age gate; daily submission limit; report button.                                                                                                                    |
| Database loss                         | WAL mode, daily `VACUUM INTO` backups with retention, on-demand `/backup`.                                                                                                                                                                                                                                    |

## Token handling (summary)

1. Developer Portal → your app → **Bot → Reset Token**, copy once.
2. Paste into `.env` on the server only (`chmod 600 .env`). Never into chat, issues, screenshots or code.
3. `git check-ignore .env` must print `.env`.
4. Leak suspected → Reset Token immediately (old token stops working), update `.env`, restart, review the audit log.

## Data minimization

Stored: Discord user IDs, join/leave timestamps, invite code used (inferred), verification time, interest role choices,
warnings and moderation cases, reports, tickets and their transcripts, suggestions/votes, submissions, reputation points
and daily activity **counts**. Not stored: message content outside tickets/reports, IP addresses, emails, wallets,
presence history. Transcripts are kept on the server disk only (`data/transcripts`), not posted publicly.
Presence Intent is off by default.

## Running audits

```bash
npm run verify
```

```bash
npm audit --omit=dev
```

## Incident response

1. Compromised staff account: remove its roles, reset 2FA via Discord support, check `#mod-log` and the audit log.
2. Raid: `/config set key:verification.raidLockdown value:true`, raise the verification level in Server Settings if needed.
3. Server damaged by a nuke: `npm run builder -- plan` shows what is missing; `apply` recreates channels, roles and panels
   from the blueprint (messages from members cannot be restored).
4. Token leak: see above. Report vulnerabilities privately to the server owner.
