import { createServer, type Server } from 'node:http';
import type { BotContext } from './context.js';
import { healthSnapshot } from '../modules/admin.js';

/** Liveness/readiness endpoint for Docker/systemd checks. Exposes no secrets and no member data. */
export function startHealthServer(ctx: BotContext): Server {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || !req.url || !['/healthz', '/readyz'].includes(req.url.split('?')[0]!)) {
      res.writeHead(404).end();
      return;
    }
    const h = healthSnapshot(ctx);
    const ok = req.url.startsWith('/healthz') ? h.db : h.ready && h.db;
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ status: ok ? 'ok' : 'degraded', ...h }));
  });
  server.listen(ctx.env.HEALTH_PORT, ctx.env.HEALTH_HOST);
  return server;
}
