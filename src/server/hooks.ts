import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { HeaderPairs } from '../shared/types.js';
import type { EventBus } from './events.js';
import type { Store } from './store.js';

type HookParams = { Params: { id: string } };

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const BODILESS_STATUSES = new Set([204, 205, 304]);

/** The public side: accepts anything sent to /h/:id and records it. */
export function hookRoutes(store: Store, events: EventBus) {
  return async (app: FastifyInstance): Promise<void> => {
    // Keep bodies as the exact bytes received. Webhook signatures are computed
    // over those bytes, so parsing and re-serialising would break verification.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

    // Fastify answers 415 to a malformed Content-Type, which is just the sort of
    // request people come here to debug. The original stays in rawHeaders.
    app.addHook('onRequest', async (request) => {
      request.raw.headers['content-type'] = 'application/octet-stream';
    });

    for (const url of ['/h/:id', '/h/:id/*']) {
      app.route<HookParams>({ method: METHODS, url, ...rateLimit, handler: capture });
    }

    function capture(request: FastifyRequest<HookParams>, reply: FastifyReply) {
      const endpoint = store.findById(request.params.id);
      if (!endpoint) return reply.code(404).send({ error: 'This endpoint does not exist or has expired.' });

      const headers = pairHeaders(request.raw.rawHeaders);
      const summary = store.addRequest(endpoint.id, {
        method: request.method,
        ...splitUrl(request.raw.url ?? ''),
        headers,
        contentType: headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? null,
        body: Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
        ip: request.ip,
      });
      events.publish(endpoint.id, { type: 'request', request: summary });

      reply.code(endpoint.responseStatus);
      return BODILESS_STATUSES.has(endpoint.responseStatus) ? reply.send() : reply.send({ received: true });
    }
  };
}

const rateLimit = {
  config: {
    rateLimit: {
      max: 300,
      timeWindow: '1 minute',
      // Per endpoint: big senders deliver from many addresses.
      keyGenerator: (request: FastifyRequest) => `hook:${(request.params as { id: string }).id}`,
    },
  },
};

/** Works on the raw URL so percent-encoding survives exactly as sent. */
export function splitUrl(rawUrl: string): { path: string; query: string } {
  const queryStart = rawUrl.indexOf('?');
  const pathname = queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);
  return {
    path: pathname.replace(/^\/h\/[^/]+/, '') || '/',
    query: queryStart === -1 ? '' : rawUrl.slice(queryStart + 1),
  };
}

/** Node gives raw headers as a flat [name, value, name, value] list. */
function pairHeaders(raw: string[]): HeaderPairs {
  const pairs: HeaderPairs = [];
  for (let i = 0; i < raw.length; i += 2) pairs.push([raw[i]!, raw[i + 1]!]);
  return pairs;
}
