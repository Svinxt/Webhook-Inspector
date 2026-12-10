import { useState } from 'react';
import { api, messageOf } from '../api.js';
import { remembered } from '../storage.js';

export function Landing() {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const lastKey = remembered.lastKey();

  async function create() {
    setCreating(true);
    setError(undefined);
    try {
      const { inspectKey } = await api.createEndpoint();
      location.assign(`/i/${inspectKey}`);
    } catch (cause) {
      setError(messageOf(cause));
      setCreating(false);
    }
  }

  return (
    <main className="landing">
      <div className="landing-copy">
        <h1>See exactly what a webhook sends you</h1>
        <p>
          Create a URL and give it to Stripe, GitHub or whatever you're integrating. Each request shows up here as it
          arrives, with its headers and body untouched. Then replay it against your own server until your handler works.
        </p>
        <div className="landing-actions">
          <button type="button" className="button-bright" onClick={create} disabled={creating}>
            {creating ? 'Creating…' : 'Create a URL'}
          </button>
          {lastKey && <a href={`/i/${lastKey}`}>Open your last one</a>}
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}
