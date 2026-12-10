import { request as httpRequest } from 'node:http';
import { describe, expect, it } from 'vitest';
import { startInspector } from './helpers.js';

describe('capturing requests', () => {
  it('records the method, sub-path, query and body', async () => {
    const { base, createEndpoint, list, detail } = await startInspector();
    const { id, inspectKey } = await createEndpoint();

    const response = await fetch(`${base}/h/${id}/orders/a%2Fb?source=shop&x=%20`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    });
    expect(response.status).toBe(200);

    const { requests } = await list(inspectKey);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'PUT',
      path: '/orders/a%2Fb',
      query: 'source=shop&x=%20',
      contentType: 'application/json',
      size: 11,
    });
    expect((await detail(inspectKey, requests[0]!.id)).body).toEqual({ encoding: 'utf8', data: '{"ok":true}' });
  });

  it('keeps the exact bytes, even when the JSON is invalid or the body is binary', async () => {
    const { base, createEndpoint, list, detail } = await startInspector();
    const { id, inspectKey } = await createEndpoint();
    const binary = Buffer.from([0xff, 0x00, 0xfe, 0x80]);

    await fetch(`${base}/h/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ "spaced" :1.0, oops',
    });
    await fetch(`${base}/h/${id}`, { method: 'POST', body: binary });

    const [second, first] = (await list(inspectKey)).requests;
    expect((await detail(inspectKey, first!.id)).body.data).toBe('{ "spaced" :1.0, oops');
    expect((await detail(inspectKey, second!.id)).body).toEqual({
      encoding: 'base64',
      data: binary.toString('base64'),
    });
  });

  it('keeps repeated headers and their original casing', async () => {
    const { base, createEndpoint, list, detail } = await startInspector();
    const { id, inspectKey } = await createEndpoint();

    await new Promise<void>((resolve, reject) => {
      httpRequest(`${base}/h/${id}`, { method: 'POST', headers: { 'X-Tag': ['one', 'two'] } }, (res) => {
        res.resume().on('end', resolve);
      })
        .on('error', reject)
        .end();
    });

    const [captured] = (await list(inspectKey)).requests;
    const { headers } = await detail(inspectKey, captured!.id);
    expect(headers.filter(([name]) => name === 'X-Tag')).toEqual([
      ['X-Tag', 'one'],
      ['X-Tag', 'two'],
    ]);
  });

  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('accepts %s', async (method) => {
    const { base, createEndpoint, list } = await startInspector();
    const { id, inspectKey } = await createEndpoint();
    expect((await fetch(`${base}/h/${id}`, { method })).status).toBe(200);
    expect((await list(inspectKey)).requests[0]?.method).toBe(method);
  });

  it('captures requests whose content type is malformed', async () => {
    const { base, createEndpoint, list } = await startInspector();
    const { id, inspectKey } = await createEndpoint();
    const response = await fetch(`${base}/h/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'nonsense' },
      body: 'hi',
    });
    expect(response.status).toBe(200);
    expect((await list(inspectKey)).requests).toHaveLength(1);
  });

  it('answers with the status the owner chose', async () => {
    const { base, createEndpoint } = await startInspector();
    const { id, inspectKey } = await createEndpoint();
    const setStatus = (responseStatus: number) =>
      fetch(`${base}/api/inspect/${inspectKey}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ responseStatus }),
      });

    expect((await setStatus(503)).status).toBe(200);
    expect((await fetch(`${base}/h/${id}`, { method: 'POST' })).status).toBe(503);
    expect((await setStatus(204)).status).toBe(200);
    expect((await fetch(`${base}/h/${id}`, { method: 'POST' })).status).toBe(204);
    expect((await setStatus(99)).status).toBe(400);
  });

  it('rejects bodies over the limit', async () => {
    const { base, createEndpoint, list } = await startInspector({ maxBodyBytes: 10 });
    const { id, inspectKey } = await createEndpoint();
    expect((await fetch(`${base}/h/${id}`, { method: 'POST', body: 'x'.repeat(11) })).status).toBe(413);
    expect((await list(inspectKey)).requests).toHaveLength(0);
  });

  it('limits how fast one endpoint can be hit', async () => {
    const { base, createEndpoint } = await startInspector();
    const { id } = await createEndpoint();
    const other = await createEndpoint();
    const statuses = await Promise.all(Array.from({ length: 301 }, async () => (await fetch(`${base}/h/${id}`)).status));
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
    expect((await fetch(`${base}/h/${other.id}`)).status).toBe(200);
  });
});

describe('access', () => {
  it('does not let the public id be used to inspect', async () => {
    const { base, createEndpoint } = await startInspector();
    const { id } = await createEndpoint();
    expect((await fetch(`${base}/api/inspect/${id}`)).status).toBe(404);
  });

  it("does not let one key read another endpoint's request", async () => {
    const { base, createEndpoint, list } = await startInspector();
    const mine = await createEndpoint();
    const theirs = await createEndpoint();
    await fetch(`${base}/h/${theirs.id}`, { method: 'POST', body: 'secret' });
    const [captured] = (await list(theirs.inspectKey)).requests;

    const response = await fetch(`${base}/api/inspect/${mine.inspectKey}/requests/${captured!.id}`);
    expect(response.status).toBe(404);
  });
});
