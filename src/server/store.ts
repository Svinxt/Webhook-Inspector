import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type { Endpoint, HeaderPairs, Replay, RequestSummary } from '../shared/types.js';

export interface CapturedRequest {
  method: string;
  path: string;
  query: string;
  headers: HeaderPairs;
  contentType: string | null;
  body: Buffer;
  ip: string;
}

export interface StoredRequest extends CapturedRequest, RequestSummary {}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS endpoints (
    id             TEXT PRIMARY KEY,
    inspectKey     TEXT NOT NULL UNIQUE,
    responseStatus INTEGER NOT NULL DEFAULT 200,
    createdAt      INTEGER NOT NULL,
    expiresAt      INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS endpoints_expiry ON endpoints (expiresAt);

  -- AUTOINCREMENT guarantees ids are never reused, so they work as a stream cursor.
  CREATE TABLE IF NOT EXISTS requests (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    endpointId  TEXT NOT NULL REFERENCES endpoints (id) ON DELETE CASCADE,
    method      TEXT NOT NULL,
    path        TEXT NOT NULL,
    query       TEXT NOT NULL,
    headers     TEXT NOT NULL,
    contentType TEXT,
    body        BLOB NOT NULL,
    ip          TEXT NOT NULL,
    receivedAt  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS requests_by_endpoint ON requests (endpointId, id);

  CREATE TABLE IF NOT EXISTS replays (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    requestId    INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
    targetUrl    TEXT NOT NULL,
    status       INTEGER,
    durationMs   INTEGER NOT NULL,
    responseBody TEXT,
    error        TEXT,
    createdAt    INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS replays_by_request ON replays (requestId, id);
`;

const SUMMARY = 'id, method, path, query, contentType, length(body) AS size, receivedAt';

export class Store {
  readonly #db: Database.Database;

  constructor(
    path: string,
    private readonly maxRequestsPerEndpoint: number,
    private readonly now: () => number = Date.now,
  ) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.#db = new Database(path);
    this.#db.pragma('journal_mode = WAL');
    this.#db.pragma('foreign_keys = ON');
    this.#db.exec(SCHEMA);
  }

  createEndpoint(ttlMs: number): Endpoint {
    const createdAt = this.now();
    const endpoint: Endpoint = {
      id: randomBytes(9).toString('base64url'),
      inspectKey: randomBytes(24).toString('base64url'),
      responseStatus: 200,
      createdAt,
      expiresAt: createdAt + ttlMs,
    };
    this.#db
      .prepare(
        `INSERT INTO endpoints (id, inspectKey, responseStatus, createdAt, expiresAt)
         VALUES (@id, @inspectKey, @responseStatus, @createdAt, @expiresAt)`,
      )
      .run(endpoint);
    return endpoint;
  }

  findById(id: string): Endpoint | undefined {
    return this.#db
      .prepare<[string, number], Endpoint>('SELECT * FROM endpoints WHERE id = ? AND expiresAt > ?')
      .get(id, this.now());
  }

  findByKey(key: string): Endpoint | undefined {
    return this.#db
      .prepare<[string, number], Endpoint>('SELECT * FROM endpoints WHERE inspectKey = ? AND expiresAt > ?')
      .get(key, this.now());
  }

  setResponseStatus(endpointId: string, status: number): void {
    this.#db.prepare('UPDATE endpoints SET responseStatus = ? WHERE id = ?').run(status, endpointId);
  }

  /** Saves a request and drops the oldest ones past the per-endpoint limit. */
  addRequest(endpointId: string, request: CapturedRequest): RequestSummary {
    const receivedAt = this.now();
    const id = this.#db.transaction(() => {
      const { lastInsertRowid } = this.#db
        .prepare(
          `INSERT INTO requests (endpointId, method, path, query, headers, contentType, body, ip, receivedAt)
           VALUES (@endpointId, @method, @path, @query, @headers, @contentType, @body, @ip, @receivedAt)`,
        )
        .run({ ...request, headers: JSON.stringify(request.headers), endpointId, receivedAt });
      this.#db
        .prepare(
          `DELETE FROM requests WHERE endpointId = ? AND id <=
             (SELECT id FROM requests WHERE endpointId = ? ORDER BY id DESC LIMIT 1 OFFSET ?)`,
        )
        .run(endpointId, endpointId, this.maxRequestsPerEndpoint);
      return Number(lastInsertRowid);
    })();

    const { method, path, query, contentType, body } = request;
    return { id, method, path, query, contentType, size: body.length, receivedAt };
  }

  /** Newest first. */
  listRequests(endpointId: string): RequestSummary[] {
    return this.#db
      .prepare<[string], RequestSummary>(`SELECT ${SUMMARY} FROM requests WHERE endpointId = ? ORDER BY id DESC`)
      .all(endpointId);
  }

  /** Oldest first, for catching a reconnecting client up. */
  requestsAfter(endpointId: string, afterId: number): RequestSummary[] {
    return this.#db
      .prepare<[string, number], RequestSummary>(
        `SELECT ${SUMMARY} FROM requests WHERE endpointId = ? AND id > ? ORDER BY id`,
      )
      .all(endpointId, afterId);
  }

  /** Scoped to the endpoint so one key can't read another endpoint's requests. */
  getRequest(endpointId: string, requestId: number): StoredRequest | undefined {
    const row = this.#db
      .prepare<[string, number], Omit<StoredRequest, 'headers'> & { headers: string }>(
        `SELECT ${SUMMARY}, headers, body, ip FROM requests WHERE endpointId = ? AND id = ?`,
      )
      .get(endpointId, requestId);
    return row && { ...row, headers: JSON.parse(row.headers) as HeaderPairs };
  }

  clearRequests(endpointId: string): void {
    this.#db.prepare('DELETE FROM requests WHERE endpointId = ?').run(endpointId);
  }

  /** Returns undefined if the request was deleted while the replay was in flight. */
  addReplay(requestId: number, replay: Omit<Replay, 'id' | 'createdAt'>): Replay | undefined {
    const createdAt = this.now();
    const { changes, lastInsertRowid } = this.#db
      .prepare(
        `INSERT INTO replays (requestId, targetUrl, status, durationMs, responseBody, error, createdAt)
         SELECT @requestId, @targetUrl, @status, @durationMs, @responseBody, @error, @createdAt
         WHERE EXISTS (SELECT 1 FROM requests WHERE id = @requestId)`,
      )
      .run({ ...replay, requestId, createdAt });
    return changes ? { ...replay, id: Number(lastInsertRowid), createdAt } : undefined;
  }

  /** Newest first. */
  listReplays(requestId: number): Replay[] {
    return this.#db
      .prepare<[number], Replay>(
        `SELECT id, targetUrl, status, durationMs, responseBody, error, createdAt
         FROM replays WHERE requestId = ? ORDER BY id DESC LIMIT 20`,
      )
      .all(requestId);
  }

  /** Requests and replays go with their endpoint through ON DELETE CASCADE. */
  deleteExpired(): number {
    return this.#db.prepare('DELETE FROM endpoints WHERE expiresAt <= ?').run(this.now()).changes;
  }

  close(): void {
    this.#db.close();
  }
}
