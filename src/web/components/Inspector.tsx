import { useEffect, useState } from 'react';
import { api, messageOf } from '../api.js';
import { formatDuration } from '../format.js';
import { remembered } from '../storage.js';
import { type Connection, useInspector } from '../useInspector.js';
import { ArrivalStrip } from './ArrivalStrip.js';
import { CopyButton } from './CopyButton.js';
import { RequestList } from './RequestList.js';
import { RequestView } from './RequestView.js';

const STATUSES: [code: number, label: string][] = [
  [200, '200 OK'],
  [204, '204 No content'],
  [400, '400 Bad request'],
  [401, '401 Unauthorized'],
  [410, '410 Gone'],
  [429, '429 Too many requests'],
  [500, '500 Server error'],
  [503, '503 Unavailable'],
];

const CONNECTION_LABEL: Record<Connection, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
};

export function Inspector({ inspectKey }: { inspectKey: string }) {
  const { endpoint, setEndpoint, requests, connection, problem } = useInspector(inspectKey);
  const [pickedId, setPickedId] = useState<number>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (endpoint) remembered.setLastKey(endpoint.inspectKey);
  }, [endpoint]);

  if (problem) {
    return (
      <main className="landing">
        <div className="landing-copy">
          <h1>{problem.gone ? 'This URL is no longer active' : "This page didn't load"}</h1>
          <p>{problem.message}</p>
          <div className="landing-actions">
            <a className="button-bright" href={problem.gone ? '/' : location.href}>
              {problem.gone ? 'Create a new URL' : 'Try again'}
            </a>
          </div>
        </div>
      </main>
    );
  }
  if (!endpoint) return null;

  const hookUrl = `${location.origin}/h/${endpoint.id}`;
  const selectedId = requests.some(({ id }) => id === pickedId) ? pickedId : requests[0]?.id;
  // Pin the choice, so requests arriving later don't pull the view away.
  if (selectedId !== pickedId) setPickedId(selectedId);

  const attempt = async (action: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const clear = () => {
    if (confirm(`Delete all ${requests.length} captured requests?`)) void attempt(() => api.clear(inspectKey));
  };

  return (
    <>
      <header className="band">
        <div className="band-top">
          <a href="/" className="brand">
            Webhook Inspector
          </a>
          <span className="connection" data-state={connection} role="status">
            {CONNECTION_LABEL[connection]}
          </span>
        </div>
        <div className="hook">
          <h1>{hookUrl}</h1>
          <CopyButton text={hookUrl} label="Copy URL" className="button-bright" />
        </div>
        <ArrivalStrip requests={requests} selectedId={selectedId} onSelect={setPickedId} />
      </header>

      <div className="toolbar">
        <label>
          Respond with{' '}
          <select
            value={endpoint.responseStatus}
            onChange={(event) =>
              void attempt(async () => setEndpoint(await api.setResponseStatus(inspectKey, Number(event.target.value))))
            }
          >
            {STATUSES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <span className="quiet">Deleted in {formatDuration(endpoint.expiresAt - Date.now())}</span>
        {requests.length > 0 && (
          <button type="button" onClick={clear}>
            Clear requests
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </div>

      {selectedId === undefined ? (
        <Waiting hookUrl={hookUrl} onError={setError} />
      ) : (
        <main className="panes">
          <RequestList requests={requests} selectedId={selectedId} onSelect={setPickedId} />
          <RequestView key={selectedId} inspectKey={inspectKey} requestId={selectedId} hookUrl={hookUrl} />
        </main>
      )}
    </>
  );
}

function Waiting({ hookUrl, onError }: { hookUrl: string; onError: (message: string) => void }) {
  const command = `curl ${hookUrl} \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event":"order.paid","total":42.00}'`;

  const sendTest = () =>
    fetch(`${hookUrl}/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"event":"order.paid","order":{"id":9007199254740993,"total":42.00,"currency":"USD"}}',
    }).catch(() => onError("Can't reach the server. Check your connection and try again."));

  return (
    <main className="waiting">
      <h2>Waiting for the first request</h2>
      <p>Paste the URL above into the service you're testing, or run this in a terminal:</p>
      <pre tabIndex={0}>{command}</pre>
      <div className="waiting-actions">
        <button type="button" className="button-solid" onClick={sendTest}>
          Send a test request
        </button>
        <CopyButton text={command} label="Copy command" />
      </div>
    </main>
  );
}
