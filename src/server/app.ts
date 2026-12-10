import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { apiRoutes } from './api.js';
import type { Config } from './config.js';
import { EventBus } from './events.js';
import { hookRoutes } from './hooks.js';
import { Replayer } from './replay.js';
import { Store } from './store.js';

const SWEEP_INTERVAL_MS = 60_000;
const WEB_ROOT = fileURLToPath(new URL('../../dist/web', import.meta.url));

export async function buildApp(config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: config.maxBodyBytes,
    trustProxy: config.trustProxy,
    // Open event streams would otherwise keep the server from shutting down.
    forceCloseConnections: true,
    logger: {
      level: config.logLevel,
      serializers: {
        req: (request) => ({ method: request.method, url: redactKey(request.url) }),
      },
    },
  });

  const store = new Store(config.databasePath, config.maxRequestsPerEndpoint);
  const events = new EventBus();
  const replayer = new Replayer(config.allowPrivateTargets);

  const sweeper = setInterval(() => {
    const removed = store.deleteExpired();
    if (removed > 0) app.log.info({ removed }, 'deleted expired endpoints');
  }, SWEEP_INTERVAL_MS);

  app.addHook('onClose', async () => {
    clearInterval(sweeper);
    await replayer.close();
    store.close();
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    // Inspect keys live in the page URL, so never pass it on to other sites.
    reply.header('referrer-policy', 'no-referrer');
    reply.header('content-security-policy', "default-src 'self'; frame-ancestors 'none'");
  });

  await app.register(rateLimit, { global: false });
  await app.register(hookRoutes(store, events));
  await app.register(apiRoutes(config, store, events, replayer), { prefix: '/api' });

  // In development Vite serves the client, so there may be nothing built yet.
  if (existsSync(WEB_ROOT)) {
    await app.register(fastifyStatic, { root: WEB_ROOT });
    app.get('/i/:key', (_request, reply) => reply.sendFile('index.html'));
  }

  return app;
}

export function redactKey(url: string): string {
  return url.replace(/^(\/api\/inspect|\/i)\/[^/?]+/, '$1/[key]');
}
