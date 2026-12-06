#!/bin/sh
# Docker deployments: daily backup from the host (the bot also backs up daily by itself).
# crontab -e →  17 3 * * * /opt/reborn-discord/deploy/backup-cron.sh >> /opt/reborn-discord/backups/cron.log 2>&1
set -eu
cd "$(dirname "$0")/.."
docker compose run --rm --entrypoint node builder --disable-warning=ExperimentalWarning dist/scripts/backupDb.js
