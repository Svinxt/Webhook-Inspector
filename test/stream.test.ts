import { describe, expect, it } from 'vitest';
import type { RequestSummary } from '../src/shared/types.js';
import { startInspector } from './helpers.js';

/** Reads the event stream until `count` named events have arrived. */
async function readEvents(url: string, count: number, headers: Record<string, string> = {}) {
  const controller = new AbortController();
  const response = await fetch(url, { headers, signal: controller.signal });
  const events: { event: string; data: unknown }[] = [];
  const done = (async () => {
    let buffer = '';
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop()!;
      for (const block of blocks) {
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event && data) events.push({ event, data: JSON.parse(data) });
      }
      if (events.length >= count) break;
    }
    controller.abort();
    return events;
  })();
  return done;
}

describe('live stream', () => {
  it('pushes new requests and clears as they happen', async () => {
    const { base, createEndpoint } = await startInspector();
    const { id, inspectKey } = await createEndpoint();

    const events = readEvents(`${base}/api/inspect/${inspectKey}/events`, 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await fetch(`${base}/h/${id}/live`, { method: 'POST' });
    await fetch(`${base}/api/inspect/${inspectKey}/requests`, { method: 'DELETE' });

    expect(await events).toEqual([
      { event: 'request', data: expect.objectContaining({ path: '/live', method: 'POST' }) },
      { event: 'cleared', data: {} },
    ]);
  });

  it('sends only what was missed when a client reconnects', async () => {
    const { base, createEndpoint, list } = await startInspector();
    const { id, inspectKey } = await createEndpoint();
    for (const path of ['one', 'two', 'three']) await fetch(`${base}/h/${id}/${path}`);
    const first = (await list(inspectKey)).requests.at(-1)!;

    const missed = await readEvents(`${base}/api/inspect/${inspectKey}/events?after=0`, 2, {
      'last-event-id': String(first.id),
    });
    expect(missed.map(({ data }) => (data as RequestSummary).path)).toEqual(['/two', '/three']);
  });
});
