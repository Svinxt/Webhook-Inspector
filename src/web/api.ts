import type { Endpoint, Replay, RequestDetail, RequestSummary } from '../shared/types.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }).catch(() => {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, messageFor(response.status, payload));
  return payload as T;
}

function messageFor(status: number, payload: { error?: string }): string {
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  return payload.error ?? `The server answered with ${status}.`;
}

export const api = {
  createEndpoint: () => call<Endpoint>('/endpoints', 'POST'),
  inspect: (key: string) => call<{ endpoint: Endpoint; requests: RequestSummary[] }>(`/inspect/${key}`),
  setResponseStatus: (key: string, responseStatus: number) =>
    call<Endpoint>(`/inspect/${key}`, 'PATCH', { responseStatus }),
  clear: (key: string) => call<void>(`/inspect/${key}/requests`, 'DELETE'),
  request: (key: string, id: number) => call<RequestDetail>(`/inspect/${key}/requests/${id}`),
  replay: (key: string, id: number, url: string) =>
    call<Replay>(`/inspect/${key}/requests/${id}/replay`, 'POST', { url }),
};

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong.';
