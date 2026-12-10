import { type FormEvent, useState } from 'react';
import type { Replay } from '../../shared/types.js';
import { api, messageOf } from '../api.js';
import { formatTime } from '../format.js';
import { remembered } from '../storage.js';

interface Props {
  inspectKey: string;
  requestId: number;
  replays: Replay[];
  onReplayed: (replay: Replay) => void;
}

export function ReplayPanel({ inspectKey, requestId, replays, onReplayed }: Props) {
  const [url, setUrl] = useState(remembered.replayUrl);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(undefined);
    remembered.setReplayUrl(url);
    try {
      onReplayed(await api.replay(inspectKey, requestId, url));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="replay">
      <form onSubmit={submit}>
        <label htmlFor="replay-url">Replay this request to</label>
        <div className="replay-field">
          <input
            id="replay-url"
            type="url"
            required
            placeholder="https://your-server.example/webhooks"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button type="submit" className="button-solid" disabled={sending}>
            {sending ? 'Replaying…' : 'Replay'}
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {replays.length > 0 && (
        <ol className="replays" aria-live="polite">
          {replays.map((replay) => (
            <li key={replay.id}>
              <ReplayResult replay={replay} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ReplayResult({ replay }: { replay: Replay }) {
  const ok = replay.status !== null && replay.status < 400;
  const line = (
    <>
      <strong data-ok={ok}>{replay.status ?? 'Failed'}</strong>
      <span className="replay-url">{replay.targetUrl}</span>
      <span className="replay-meta">
        {replay.durationMs} ms at {formatTime(replay.createdAt)}
      </span>
    </>
  );
  if (replay.error) {
    return (
      <>
        <div className="replay-line">{line}</div>
        <p>{replay.error}</p>
      </>
    );
  }
  return (
    <details>
      <summary className="replay-line">{line}</summary>
      <pre tabIndex={0}>{replay.responseBody || 'The response had no body.'}</pre>
    </details>
  );
}
