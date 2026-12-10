import { useEffect, useState } from 'react';
import type { RequestSummary } from '../../shared/types.js';
import { formatDuration, formatSize, formatTime } from '../format.js';

const MINUTE = 60_000;
const WINDOWS = [MINUTE, 5 * MINUTE, 30 * MINUTE, 3 * 60 * MINUTE, 12 * 60 * MINUTE, 48 * 60 * MINUTE];

interface Props {
  requests: RequestSummary[];
  selectedId: number | undefined;
  onSelect: (id: number) => void;
}

/**
 * Every request as a bar on a timeline, taller for bigger bodies. It makes
 * bursts and retry back-off visible, which a plain list hides.
 */
export function ArrivalStrip({ requests, selectedId, onSelect }: Props) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [requests]);

  const oldestAge = now - (requests.at(-1)?.receivedAt ?? now);
  const span = WINDOWS.find((window) => window >= oldestAge) ?? oldestAge;

  return (
    <div className="strip">
      {/* The list below has the same requests in an accessible form. */}
      <div className="strip-track" aria-hidden="true">
        {requests.map((request) => {
          const age = Math.max(0, now - request.receivedAt);
          return (
            <button
              key={request.id}
              type="button"
              tabIndex={-1}
              className="bar"
              data-selected={request.id === selectedId || undefined}
              title={`${request.method} ${request.path}, ${formatSize(request.size)}, ${formatTime(request.receivedAt)}`}
              style={{ right: `${(age / span) * 100}%`, height: barHeight(request.size) }}
              onClick={() => onSelect(request.id)}
            />
          );
        })}
      </div>
      <div className="strip-scale">
        <span>{formatDuration(span)} ago</span>
        <span>Now</span>
      </div>
    </div>
  );
}

/** Log scale: bodies run from nothing to a megabyte. */
function barHeight(size: number): string {
  return `${22 + Math.min(1, Math.log10(size + 1) / 6) * 78}%`;
}
