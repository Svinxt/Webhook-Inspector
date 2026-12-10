import { describe, expect, it } from 'vitest';
import { replayHeaders } from '../src/server/replay.js';
import { isPublicAddress } from '../src/server/safe-lookup.js';
import type { Replay } from '../src/shared/types.js';
import { startInspector, startTarget } from './helpers.js';

async function captureOne(inspector: Awaited<ReturnType<typeof startInspector>>) {
  const { id, inspectKey } = await inspector.createEndpoint();
  await fetch(`${inspector.base}/h/${id}?attempt=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-signature': 'abc123' },
    body: '{ "total": 1.00 }',
  });
  const [captured] = (await inspector.list(inspectKey)).requests;
  return { key: inspectKey, requestId: captured!.id };
}

describe('replaying', () => {
  it('sends the same method, query, headers and bytes, and records the result', async () => {
    const inspector = await startInspector({ allowPrivateTargets: true });
    const { key, requestId } = await captureOne(inspector);
    let received = {};
    const target = await startTarget(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      received = {
        method: req.method,
        url: req.url,
        signature: req.headers['x-signature'],
        host: req.headers.host,
        body: Buffer.concat(chunks).toString(),
      };
      res.writeHead(422).end('bad total');
    });

    const replay = (await (await inspector.replay(key, requestId, `${target}/hooks`)).json()) as Replay;

    expect(received).toEqual({
      method: 'POST',
      url: '/hooks?attempt=1',
      signature: 'abc123',
      host: new URL(target).host,
      body: '{ "total": 1.00 }',
    });
    expect(replay).toMatchObject({ status: 422, responseBody: 'bad total', error: null });
    expect((await inspector.detail(key, requestId)).replays).toEqual([replay]);
  });

  it('cuts off very large responses', async () => {
    const inspector = await startInspector({ allowPrivateTargets: true });
    const { key, requestId } = await captureOne(inspector);
    const target = await startTarget((_req, res) => {
      res.on('error', () => {});
      const timer = setInterval(() => res.write('x'.repeat(16 * 1024)), 1);
      res.on('close', () => clearInterval(timer));
    });
    const replay = (await (await inspector.replay(key, requestId, target)).json()) as Replay;
    expect(replay.responseBody).toHaveLength(64 * 1024);
  });

  it('reports an unreachable target instead of failing', async () => {
    const inspector = await startInspector({ allowPrivateTargets: true });
    const { key, requestId } = await captureOne(inspector);
    const replay = (await (await inspector.replay(key, requestId, 'http://127.0.0.1:1')).json()) as Replay;
    expect(replay.status).toBeNull();
    expect(replay.error).toMatch(/Connection refused/);
  });

  it.each(['ftp://example.com', 'not a url', 'file:///etc/passwd'])('rejects %s', async (url) => {
    const inspector = await startInspector();
    const { key, requestId } = await captureOne(inspector);
    expect((await inspector.replay(key, requestId, url)).status).toBe(400);
  });

  // "localhost" goes through DNS; the rest are literals, including disguised ones.
  it.each(['localhost', '127.0.0.1', '2130706433', '0x7f.1', '[::1]', '[::ffff:127.0.0.1]'])(
    'never connects to %s unless private targets are allowed',
    async (host) => {
      const inspector = await startInspector();
      const { key, requestId } = await captureOne(inspector);
      let hits = 0;
      const target = new URL(await startTarget((_req, res) => void (hits++, res.end())));

      const response = await inspector.replay(key, requestId, `http://${host}:${target.port}/`);
      const replay = (await response.json()) as Replay;
      expect(replay.error).toMatch(/^Blocked/);
      expect(hits).toBe(0);
    },
  );

  it('does not follow redirects', async () => {
    const inspector = await startInspector({ allowPrivateTargets: true });
    const { key, requestId } = await captureOne(inspector);
    let hits = 0;
    const target = await startTarget((_req, res) => {
      hits++;
      res.writeHead(307, { location: '/again' }).end();
    });
    const replay = (await (await inspector.replay(key, requestId, target)).json()) as Replay;
    expect(replay.status).toBe(307);
    expect(hits).toBe(1);
  });
});

describe('replayHeaders', () => {
  it('drops connection-level headers, including ones named by Connection', () => {
    expect(
      replayHeaders([
        ['Host', 'old.example'],
        ['Connection', 'keep-alive, X-Hop'],
        ['X-Hop', '1'],
        ['Content-Length', '5'],
        ['X-Signature', 'abc'],
      ]),
    ).toEqual([['X-Signature', 'abc']]);
  });
});

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '2606:4700:4700::1111'])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:10.0.0.1',
    '64:ff9b::7f00:1',
    'garbage',
  ])('blocks %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});
