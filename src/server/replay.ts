import { Agent, request } from 'undici';
import type { HeaderPairs, Replay } from '../shared/types.js';
import { assertPublicIfLiteral, BlockedAddressError, publicOnlyLookup } from './safe-lookup.js';
import type { CapturedRequest } from './store.js';

const MAX_RESPONSE_BYTES = 64 * 1024;

/**
 * Headers that describe the original connection rather than the message.
 * accept-encoding goes too, so the response we show is readable text.
 */
const DROPPED_HEADERS = new Set([
  'accept-encoding',
  'connection',
  'content-length',
  'expect',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export function replayHeaders(headers: HeaderPairs): HeaderPairs {
  // The Connection header can name further headers that only applied to that hop.
  const hopSpecific = headers
    .filter(([name]) => name.toLowerCase() === 'connection')
    .flatMap(([, value]) => value.split(',').map((name) => name.trim().toLowerCase()));
  const dropped = new Set([...DROPPED_HEADERS, ...hopSpecific]);
  return headers.filter(([name]) => !dropped.has(name.toLowerCase()));
}

export function parseTarget(input: string): URL | undefined {
  if (!URL.canParse(input)) return undefined;
  const url = new URL(input);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
}

export class Replayer {
  readonly #agent: Agent;

  constructor(
    private readonly allowPrivateTargets: boolean,
    private readonly timeoutMs = 10_000,
  ) {
    this.#agent = new Agent({ connect: allowPrivateTargets ? {} : { lookup: publicOnlyLookup } });
  }

  /** Sends the captured request to `target`. Failures are results, not exceptions. */
  async send(captured: CapturedRequest, target: URL): Promise<Omit<Replay, 'id' | 'createdAt'>> {
    const url = new URL(target);
    if (!url.search && captured.query) url.search = captured.query;

    const startedAt = performance.now();
    const result = { targetUrl: url.href, status: null, responseBody: null, error: null };
    const elapsed = () => Math.round(performance.now() - startedAt);

    try {
      if (!this.allowPrivateTargets) assertPublicIfLiteral(url);
      // undici doesn't follow redirects, so a public host can't bounce us to a private one.
      const response = await request(url, {
        dispatcher: this.#agent,
        method: captured.method as 'POST',
        headers: replayHeaders(captured.headers).flat(),
        body: captured.body.length > 0 ? captured.body : null,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const responseBody = await readUpTo(response.body, MAX_RESPONSE_BYTES);
      return { ...result, status: response.statusCode, responseBody, durationMs: elapsed() };
    } catch (error) {
      return { ...result, error: describe(error, this.timeoutMs), durationMs: elapsed() };
    }
  }

  close(): Promise<void> {
    return this.#agent.destroy();
  }
}

async function readUpTo(stream: AsyncIterable<Buffer>, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  // Leaving the loop early destroys the stream, so an endless response can't hold us here.
  for await (const chunk of stream) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= limit) break;
  }
  return Buffer.concat(chunks).subarray(0, limit).toString('utf8');
}

function describe(error: unknown, timeoutMs: number): string {
  if (error instanceof BlockedAddressError) {
    return `Blocked: ${error.message}. Set ALLOW_PRIVATE_TARGETS=true to allow this on your own machine.`;
  }
  if (!(error instanceof Error)) return 'The request failed.';
  if (error.name === 'TimeoutError') return `No complete response within ${timeoutMs / 1000} seconds.`;
  switch ((error as NodeJS.ErrnoException).code) {
    case 'ECONNREFUSED':
      return 'Connection refused. Is the server running on that port?';
    case 'ENOTFOUND':
      return 'That hostname could not be found.';
    case 'ECONNRESET':
    case 'UND_ERR_SOCKET':
      return 'The server closed the connection before responding.';
    default:
      return error.message || 'The request failed.';
  }
}
