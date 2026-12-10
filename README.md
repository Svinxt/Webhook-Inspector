# Webhook Inspector

[![CI](https://github.com/YOUR_USERNAME/webhook-inspector/actions/workflows/ci.yml/badge.svg)](https://github.com/YOUR_USERNAME/webhook-inspector/actions/workflows/ci.yml)

Get a URL, point a webhook at it, and watch requests arrive live. Then replay any of them against your own server until your handler works.

![Requests arriving live, then one being replayed](docs/demo.gif)

## What it does

- **Captures anything.** Any common method, sub-path, content type or encoding, including malformed JSON. Bodies are stored byte for byte.
- **Updates live.** Requests appear as they arrive, and a dropped connection catches up on what it missed.
- **Replays.** Send a captured request to any URL with its original method, headers and body, and see the response.
- **Simulates failures.** Choose the status code senders get back, to see how they retry. The timeline makes their back-off visible.
- **Cleans up.** Endpoints and their data are deleted after 48 hours.

## Run it

Needs Node 22.19 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The development server lets you replay to `localhost`.

With Docker:

```sh
docker build -t webhook-inspector .
docker run -p 3000:3000 -v inspector-data:/data webhook-inspector
```

Open http://localhost:3000.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks types in the server, client and tests |
| `npm run build` then `npm start` | Runs the production build |

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `3000` | |
| `HOST` | `0.0.0.0` | |
| `DATABASE_PATH` | `data/inspector.db` | |
| `ENDPOINT_TTL_HOURS` | `48` | How long an endpoint lives |
| `MAX_BODY_BYTES` | `1048576` | Larger requests get a 413 |
| `MAX_REQUESTS_PER_ENDPOINT` | `500` | The oldest are dropped first |
| `ALLOW_PRIVATE_TARGETS` | `false` | Allows replays to localhost and private networks. Never turn this on in a public deployment. |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy, so rate limits and logged IPs use the real client address |
| `LOG_LEVEL` | `info` | |

## How it works

```mermaid
flowchart LR
  sender[Webhook sender] -->|"/h/:id"| hooks[Capture]
  hooks --> db[(SQLite)]
  hooks --> bus[Event bus]
  bus -->|server-sent events| ui[Browser]
  ui -->|replay| replayer[Replayer]
  db --> replayer
  replayer --> target[Your server]
```

| Path | |
| --- | --- |
| `src/server/hooks.ts` | Public capture routes |
| `src/server/api.ts` | Private API and the live stream |
| `src/server/replay.ts`, `safe-lookup.ts` | Outgoing requests and their address checks |
| `src/server/store.ts` | All SQL |
| `src/web` | React client |

## Design decisions

**Bodies are bytes, not parsed JSON.** Webhook signatures are computed over the exact body. Parsing and re-serialising changes whitespace and numbers, which breaks verification on replay. The JSON view follows the same rule: it re-indents the original text, so `1.00` stays `1.00` and 64-bit ids aren't rounded.

**Two identifiers per endpoint.** The hook URL ends up in third-party dashboards and logs, so it can only write. Reading needs a separate 192-bit key, which is kept out of the server's logs and `Referer` headers. There are no accounts: whoever has the inspect link has access, which suits data that is gone in two days.

**Replay is guarded against SSRF.** A server that sends requests to any URL could be used to reach cloud metadata or internal services. Addresses are checked inside the socket's DNS lookup, so the address that gets checked is the one that gets connected to. Checking first and connecting afterwards would leave a gap for DNS rebinding. Redirects aren't followed, for the same reason.

**Server-sent events, not WebSockets.** Data only flows one way, and SSE gives reconnection and a resume cursor (`Last-Event-ID`) for free. Request ids double as that cursor.

**SQLite and an in-process event bus.** One process and one file are easy to run. The cost is that it can't scale past one instance. Doing so would mean Postgres for storage and Redis pub/sub or `LISTEN/NOTIFY` behind `EventBus`. The rate limits are also held in memory and would need to move.

## Limitations

- Bodies sent with `GET` or `HEAD` are ignored.
- Replay responses are cut off at 64 KB and 10 seconds.
- Compressed bodies are stored and shown as received, not decompressed.

## License

[MIT](LICENSE)
