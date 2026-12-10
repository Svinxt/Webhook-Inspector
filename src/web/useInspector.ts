import { useEffect, useState } from 'react';
import type { Endpoint, RequestSummary } from '../shared/types.js';
import { api, ApiError, messageOf } from './api.js';

export type Connection = 'connecting' | 'live' | 'reconnecting';

/** The server keeps this many per endpoint by default. No sense in holding more here. */
const MAX_REQUESTS = 500;
const RETRY_MS = 3000;

/** Loads an endpoint, then keeps its request list current over server-sent events. */
export function useInspector(inspectKey: string) {
  const [endpoint, setEndpoint] = useState<Endpoint>();
  const [requests, setRequests] = useState<RequestSummary[]>([]);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [problem, setProblem] = useState<{ gone: boolean; message: string }>();

  useEffect(() => {
    let cancelled = false;
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    async function connect(isRetry: boolean) {
      try {
        const loaded = await api.inspect(inspectKey);
        if (cancelled) return;
        setEndpoint(loaded.endpoint);
        setRequests(loaded.requests);
        listen(loaded.requests[0]?.id ?? 0);
      } catch (error) {
        if (cancelled) return;
        const gone = error instanceof ApiError && error.status === 404;
        if (isRetry && !gone) scheduleRetry();
        else setProblem({ gone, message: messageOf(error) });
      }
    }

    function scheduleRetry() {
      retry = setTimeout(() => void connect(true), RETRY_MS);
    }

    function listen(afterId: number) {
      // Ask for anything newer than the list we just got, so nothing slips in between.
      source = new EventSource(`/api/inspect/${inspectKey}/events?after=${afterId}`);
      source.onopen = () => setConnection('live');
      source.onerror = () => {
        setConnection('reconnecting');
        // The browser retries dropped connections itself but gives up on an error
        // status, such as a proxy's 502 during a deploy. From there it's up to us.
        if (source?.readyState === EventSource.CLOSED) scheduleRetry();
      };
      source.addEventListener('request', (event) => {
        const incoming = JSON.parse(event.data) as RequestSummary;
        setRequests((current) =>
          current.some(({ id }) => id === incoming.id) ? current : [incoming, ...current].slice(0, MAX_REQUESTS),
        );
      });
      source.addEventListener('cleared', () => setRequests([]));
    }

    void connect(false);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      source?.close();
    };
  }, [inspectKey]);

  return { endpoint, setEndpoint, requests, connection, problem };
}
