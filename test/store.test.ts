import { describe, expect, it } from 'vitest';
import { type CapturedRequest, Store } from '../src/server/store.js';

const sample: CapturedRequest = {
  method: 'POST',
  path: '/',
  query: '',
  headers: [],
  contentType: null,
  body: Buffer.from('hi'),
  ip: '203.0.113.1',
};

describe('Store', () => {
  it('drops the oldest requests past the limit, per endpoint', () => {
    const store = new Store(':memory:', 3);
    const busy = store.createEndpoint(1000);
    const quiet = store.createEndpoint(1000);
    store.addRequest(quiet.id, sample);
    const ids = Array.from({ length: 5 }, () => store.addRequest(busy.id, sample).id);

    expect(store.listRequests(busy.id).map(({ id }) => id)).toEqual(ids.slice(2).reverse());
    expect(store.listRequests(quiet.id)).toHaveLength(1);
  });

  it('hides endpoints the moment they expire, then deletes them with their requests', () => {
    let now = 0;
    const store = new Store(':memory:', 10, () => now);
    const endpoint = store.createEndpoint(1000);
    const { id } = store.addRequest(endpoint.id, sample);

    now = 999;
    expect(store.findById(endpoint.id)).toBeDefined();
    now = 1000;
    expect(store.findById(endpoint.id)).toBeUndefined();
    expect(store.findByKey(endpoint.inspectKey)).toBeUndefined();

    expect(store.deleteExpired()).toBe(1);
    expect(store.getRequest(endpoint.id, id)).toBeUndefined();
  });

  it('ignores a replay result for a request that was cleared meanwhile', () => {
    const store = new Store(':memory:', 10);
    const endpoint = store.createEndpoint(1000);
    const { id } = store.addRequest(endpoint.id, sample);
    store.clearRequests(endpoint.id);

    const result = { targetUrl: 'https://example.com/', status: 200, durationMs: 5, responseBody: '', error: null };
    expect(store.addReplay(id, result)).toBeUndefined();
  });
});
