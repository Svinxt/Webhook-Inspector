import type { AddressInfo } from 'node:net';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { onTestFinished } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { type Config, defaults } from '../src/server/config.js';
import type { Endpoint, RequestDetail, RequestSummary } from '../src/shared/types.js';

/** Starts the real server on a free port with an in-memory database. */
export async function startInspector(overrides: Partial<Config> = {}) {
  const app = await buildApp({ ...defaults, databasePath: ':memory:', logLevel: 'silent', ...overrides });
  const base = await app.listen({ port: 0, host: '127.0.0.1' });
  onTestFinished(() => app.close());

  const createEndpoint = async () =>
    (await (await fetch(`${base}/api/endpoints`, { method: 'POST' })).json()) as Endpoint;
  const list = async (key: string) =>
    (await (await fetch(`${base}/api/inspect/${key}`)).json()) as { endpoint: Endpoint; requests: RequestSummary[] };
  const detail = async (key: string, id: number) =>
    (await (await fetch(`${base}/api/inspect/${key}/requests/${id}`)).json()) as RequestDetail;
  const replay = (key: string, id: number, url: string) =>
    fetch(`${base}/api/inspect/${key}/requests/${id}/replay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });

  return { base, createEndpoint, list, detail, replay };
}

/** A throwaway HTTP server to replay to. */
export async function startTarget(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
