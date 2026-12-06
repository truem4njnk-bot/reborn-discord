# syntax=docker/dockerfile:1.7
# REBORN Discord infrastructure. Multi-stage, non-root, no native addons (node:sqlite), works on amd64 and arm64.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    DATABASE_PATH=/app/data/reborn.db \
    BACKUP_DIR=/app/backups \
    REPORT_DIR=/app/reports \
    HEALTH_PORT=8080
WORKDIR /app
RUN groupadd --system --gid 10001 reborn && useradd --system --uid 10001 --gid reborn --home /app reborn \
    && mkdir -p /app/data /app/backups /app/reports && chown -R reborn:reborn /app
COPY --from=build --chown=reborn:reborn /app/node_modules ./node_modules
COPY --from=build --chown=reborn:reborn /app/dist ./dist
COPY --chown=reborn:reborn package.json ./
USER reborn
VOLUME ["/app/data", "/app/backups", "/app/reports"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.HEALTH_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning"]
CMD ["dist/bot/index.js"]
