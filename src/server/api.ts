import { isUtf8 } from 'node:buffer';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Body, Endpoint, RequestDetail } from '../shared/types.js';
import type { Config } from './config.js';
import type { EventBus, InspectorEvent } from './events.js';
import { parseTarget, type Replayer } from './replay.js';
import type { Store, StoredRequest } from './store.js';

const HEARTBEAT_MS = 20_000;

type KeyParams = { Params: { key: string } };
type RequestParams = { Params: { key: string; requestId: number } };

const requestParams = {
  type: 'object',
  properties: { key: { type: 'string' }, requestId: { type: 'integer' } },
} as const;

/** The private side: everything here needs an endpoint's inspect key. */
export function apiRoutes(config: Config, store: Store, events: EventBus, replayer: Replayer) {
  return async (app: FastifyInstance): Promise<void> => {
    function requireEndpoint(key: string, reply: FastifyReply): Endpoint | undefined {
      const endpoint = store.findByKey(key);
      if (!endpoint) reply.code(404).send({ error: 'This endpoint does not exist or has expired.' });
      return endpoint;
    }

    app.get('/health', async () => ({ ok: true }));

    app.post(
      '/endpoints',
      { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
      async (_request, reply) => reply.code(201).send(store.createEndpoint(config.endpointTtlMs)),
    );

    app.get<KeyParams>('/inspect/:key', (request, reply) => {
      const endpoint = requireEndpoint(request.params.key, reply);
      if (!endpoint) return;
      reply.send({ endpoint, requests: store.listRequests(endpoint.id) });
    });

    app.patch<KeyParams & { Body: { responseStatus: number } }>(
      '/inspect/:key',
      {
        schema: {
          body: {
            type: 'object',
            required: ['responseStatus'],
            properties: { responseStatus: { type: 'integer', minimum: 200, maximum: 599 } },
          },
        },
      },
      (request, reply) => {
        const endpoint = requireEndpoint(request.params.key, reply);
        if (!endpoint) return;
        const { responseStatus } = request.body;
        store.setResponseStatus(endpoint.id, responseStatus);
        reply.send({ ...endpoint, responseStatus });
      },
    );

    app.delete<KeyParams>('/inspect/:key/requests', (request, reply) => {
      const endpoint = requireEndpoint(request.params.key, reply);
      if (!endpoint) return;
      store.clearRequests(endpoint.id);
      events.publish(endpoint.id, { type: 'cleared' });
      reply.code(204).send();
    });

    app.get<RequestParams>(
      '/inspect/:key/requests/:requestId',
      { schema: { params: requestParams } },
      (request, reply) => {
        const endpoint = requireEndpoint(request.params.key, reply);
        if (!endpoint) return;
        const stored = store.getRequest(endpoint.id, request.params.requestId);
        if (!stored) return reply.code(404).send({ error: 'That request is no longer stored.' });
        reply.send(toDetail(stored, store));
      },
    );

    app.post<RequestParams & { Body: { url: string } }>(
      '/inspect/:key/requests/:requestId/replay',
      {
        config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
        schema: {
          params: requestParams,
          body: {
            type: 'object',
            required: ['url'],
            properties: { url: { type: 'string', maxLength: 2048 } },
          },
        },
      },
      async (request, reply) => {
        const endpoint = requireEndpoint(request.params.key, reply);
        if (!endpoint) return reply;
        const stored = store.getRequest(endpoint.id, request.params.requestId);
        if (!stored) return reply.code(404).send({ error: 'That request is no longer stored.' });
        const target = parseTarget(request.body.url);
        if (!target) return reply.code(400).send({ error: 'Enter a full URL starting with http:// or https://.' });

        const replay = store.addReplay(stored.id, await replayer.send(stored, target));
        if (!replay) return reply.code(404).send({ error: 'That request is no longer stored.' });
        return reply.send(replay);
      },
    );

    app.get<KeyParams & { Querystring: { after?: number } }>(
      '/inspect/:key/events',
      { schema: { querystring: { type: 'object', properties: { after: { type: 'integer' } } } } },
      (request, reply) => {
        const endpoint = requireEndpoint(request.params.key, reply);
        if (!endpoint) return;

        reply.hijack();
        const stream = reply.raw;
        stream.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          'x-accel-buffering': 'no',
        });
        stream.write('retry: 2000\n\n');

        const send = (event: InspectorEvent): void => {
          if (event.type === 'request') {
            // The id comes back as Last-Event-ID when the browser reconnects.
            stream.write(`id: ${event.request.id}\nevent: request\ndata: ${JSON.stringify(event.request)}\n\n`);
          } else {
            stream.write('event: cleared\ndata: {}\n\n');
          }
        };

        // Nothing can arrive between catching up and subscribing: both run in the same tick.
        const lastSeen = Number(request.headers['last-event-id'] ?? request.query.after ?? 0) || 0;
        for (const missed of store.requestsAfter(endpoint.id, lastSeen)) send({ type: 'request', request: missed });
        const unsubscribe = events.subscribe(endpoint.id, send);

        // Proxies tend to drop connections that stay silent.
        const heartbeat = setInterval(() => stream.write(': keep-alive\n\n'), HEARTBEAT_MS);
        stream.on('close', () => {
          clearInterval(heartbeat);
          unsubscribe();
        });
      },
    );
  };
}

function toDetail(stored: StoredRequest, store: Store): RequestDetail {
  return { ...stored, body: encodeBody(stored.body), replays: store.listReplays(stored.id) };
}

function encodeBody(body: Buffer): Body {
  const encoding = isUtf8(body) ? 'utf8' : 'base64';
  return { encoding, data: body.toString(encoding) };
}
