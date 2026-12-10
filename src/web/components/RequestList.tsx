import type { RequestSummary } from '../../shared/types.js';
import { formatSize, formatTime } from '../format.js';

interface Props {
  requests: RequestSummary[];
  selectedId: number | undefined;
  onSelect: (id: number) => void;
}

export function RequestList({ requests, selectedId, onSelect }: Props) {
  return (
    <ol className="list">
      {requests.map((request) => (
        <li key={request.id}>
          <button
            type="button"
            className="row"
            aria-current={request.id === selectedId || undefined}
            onClick={() => onSelect(request.id)}
          >
            <Method name={request.method} />
            <span className="row-path">
              {request.path}
              {request.query && `?${request.query}`}
            </span>
            <span className="row-meta">
              <time dateTime={new Date(request.receivedAt).toISOString()}>{formatTime(request.receivedAt)}</time>
              <span>{formatSize(request.size)}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function Method({ name }: { name: string }) {
  return (
    <span className="method" data-method={name}>
      {name}
    </span>
  );
}
