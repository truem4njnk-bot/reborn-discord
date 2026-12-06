# Deployment, operations and updates

Free infrastructure only: one small Linux VM (e.g. Oracle Cloud Always Free), Docker or systemd, SQLite on local disk.

## Option A — Docker Compose (recommended)

| Task                | Command                                                  |
| ------------------- | -------------------------------------------------------- |
| Build image         | `docker compose build`                                   |
| Start / restart bot | `docker compose up -d bot`                               |
| Status & health     | `docker compose ps` (shows `healthy`)                    |
| Logs                | `docker compose logs -f --tail=200 bot`                  |
| Builder dry run     | `docker compose run --rm builder plan`                   |
| Builder apply       | `docker compose run --rm builder apply --confirm <hash>` |
| Register commands   | `docker compose run --rm deploy-commands`                |
| Stop                | `docker compose stop bot`                                |

What the compose file gives you:

- **Automatic restart:** `restart: unless-stopped` (also after a reboot, as long as Docker starts on boot:
  `sudo systemctl enable docker`).
- **Health checks:** the image `HEALTHCHECK` calls `GET /healthz` every 30 s. The endpoint is bound to `127.0.0.1:8080`
  on the host only.
- **Log rotation:** `json-file` driver, 5 × 10 MB per container.
- **Hardening:** non-root user (uid 10001), read-only root filesystem, all Linux capabilities dropped,
  `no-new-privileges`, 512 MB memory cap.
- **Data:** `./data` (SQLite + ticket transcripts), `./backups`, `./reports` are bind mounts owned by uid 10001
  (`sudo chown -R 10001:10001 data backups reports`).

To restart automatically when the bot is unhealthy (Docker itself only marks it unhealthy), add a cron entry:

```bash
(crontab -l 2>/dev/null; echo '*/5 * * * * [ "$(docker inspect -f {{.State.Health.Status}} reborn-bot)" = unhealthy ] && docker restart reborn-bot') | crontab -
```

## Option B — systemd (no Docker)

```bash
sudo useradd --system --home /opt/reborn-discord --shell /usr/sbin/nologin reborn
```

```bash
cd /opt/reborn-discord && npm ci && npm run build && npm prune --omit=dev && mkdir -p data backups reports && sudo chown -R reborn:reborn /opt/reborn-discord && sudo chmod 600 .env
```

```bash
sudo cp deploy/systemd/*.service deploy/systemd/*.timer /etc/systemd/system/ && sudo systemctl daemon-reload
```

```bash
sudo systemctl enable --now reborn-bot.service reborn-backup.timer reborn-healthcheck.timer
```

- **Automatic restart:** `Restart=always` with back-off; starts on boot.
- **Health checks:** `reborn-healthcheck.timer` calls `/healthz` every 2 minutes and restarts the unit if it fails.
- **Logs:** `journalctl -u reborn-bot -f`. Cap journald disk usage with `deploy/journald-reborn.conf`
  (copy to `/etc/systemd/journald.conf.d/`). `deploy/logrotate/reborn` is provided if you redirect output to files.
- **Hardening:** `ProtectSystem=strict`, write access only to `data/`, `backups/`, `reports/`, no capabilities.

Run builder commands as the service user: `sudo -u reborn npm run builder -- plan`.

## Backups

| What                                            | How                                                                                           | Where                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Database (daily, automatic)                     | Bot scheduler (`VACUUM INTO`, consistent while running), retention `DB_BACKUP_RETENTION` days | `backups/reborn-db-daily-YYYY-MM-DD.sqlite` |
| Database (systemd timer)                        | `reborn-backup.timer` → `dist/scripts/backupDb.js`                                            | same                                        |
| Database (Docker host cron)                     | `deploy/backup-cron.sh`                                                                       | same                                        |
| Database + guild config (on demand)             | `/backup` in Discord or `npm run db:backup`                                                   | `backups/`                                  |
| Guild configuration before every apply/rollback | automatic                                                                                     | `backups/guild-<id>-pre-apply-<ts>.json`    |

Copy `backups/` off the machine regularly (e.g. `rsync` or `scp` to your laptop). Backups contain member IDs and
moderation history: store them privately.

**Restore the database:** stop the bot, replace `data/reborn.db` with a backup file (remove `reborn.db-wal` and
`reborn.db-shm`), fix ownership, start the bot.

## Updating

```bash
cd /opt/reborn-discord && git pull
```

Docker:

```bash
docker compose build && docker compose run --rm deploy-commands && docker compose up -d bot
```

systemd:

```bash
npm ci && npm run build && npm prune --omit=dev && sudo systemctl restart reborn-bot
```

Then:

1. If the blueprint changed, run `plan`, review the report, `apply --confirm <hash>`.
2. Database migrations run automatically at start (append-only, transactional).
3. Run `/health` in Discord.

**Roll back an update:** `git checkout <previous-tag>` and repeat the update steps. Restore the database backup only if a
migration needs to be undone (migrations never delete data).

## Monitoring

- `/health` — gateway latency, database, permissions vs. runtime profile, missing builder resources, last error.
- `/bots` — DISBOARD, Wick, Statbot presence and integration roles.
- `#bot-status` — online notices, third-party bot changes, administrator-permission warnings.
- `GET http://127.0.0.1:8080/healthz` (liveness: DB ok) and `/readyz` (gateway connected).
