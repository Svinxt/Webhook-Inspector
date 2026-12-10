import { useEffect, useState } from 'react';
import type { Body, Replay, RequestDetail } from '../../shared/types.js';
import { api, messageOf } from '../api.js';
import { formatSize, formatTime, prettyJson, toCurl } from '../format.js';
import { CopyButton } from './CopyButton.js';
import { ReplayPanel } from './ReplayPanel.js';
import { Method } from './RequestList.js';

interface Props {
  inspectKey: string;
  requestId: number;
  hookUrl: string;
}

/** Give this a `key` of the request id, so each request starts from fresh state. */
export function RequestView({ inspectKey, requestId, hookUrl }: Props) {
  const [request, setRequest] = useState<RequestDetail>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    api.request(inspectKey, requestId).then(
      (loaded) => !cancelled && setRequest(loaded),
      (cause: unknown) => !cancelled && setError(messageOf(cause)),
    );
    return () => {
      cancelled = true;
    };
  }, [inspectKey, requestId]);

  if (error) return <p role="alert">{error}</p>;
  if (!request) return null;

  const addReplay = (replay: Replay) =>
    setRequest((current) => current && { ...current, replays: [replay, ...current.replays] });

  const url = request.path === '/' ? hookUrl : hookUrl + request.path;

  return (
    <article className="view">
      <header className="view-head">
        <h2>
          <Method name={request.method} /> <span className="view-path">{request.path}</span>
        </h2>
        <p>
          {formatTime(request.receivedAt)} from {request.ip}
        </p>
        <CopyButton text={toCurl(request, url)} label="Copy as curl" />
      </header>

      <ReplayPanel inspectKey={inspectKey} requestId={request.id} replays={request.replays} onReplayed={addReplay} />
      <BodySection body={request.body} size={request.size} />
      {request.query && <PairsSection title="Query" pairs={[...new URLSearchParams(request.query)]} />}
      <PairsSection title="Headers" pairs={request.headers} />
    </article>
  );
}

function BodySection({ body, size }: { body: Body; size: number }) {
  const [raw, setRaw] = useState(false);
  const pretty = body.encoding === 'utf8' ? prettyJson(body.data) : null;

  return (
    <section>
      <div className="section-head">
        <h3>Body</h3>
        <span>{formatSize(size)}</span>
        {pretty !== null && (
          <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
            Show raw
          </button>
        )}
        {size > 0 && <CopyButton text={body.data} label={body.encoding === 'base64' ? 'Copy base64' : 'Copy body'} />}
      </div>
      {size === 0 ? (
        <p className="quiet">This request had no body.</p>
      ) : (
        <>
          {body.encoding === 'base64' && <p className="quiet">Not text, so it's shown as base64.</p>}
          <pre tabIndex={0}>{raw || pretty === null ? body.data : pretty}</pre>
        </>
      )}
    </section>
  );
}

function PairsSection({ title, pairs }: { title: string; pairs: [string, string][] }) {
  return (
    <section>
      <div className="section-head">
        <h3>{title}</h3>
      </div>
      <dl className="pairs">
        {pairs.map(([name, value], index) => (
          // Names can repeat and the order never changes, so the index is the right key.
          <div key={index}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
