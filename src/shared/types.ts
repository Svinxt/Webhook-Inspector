/** Types shared by the API and the web client. */

/** Header pairs in the order they arrived. An object would lose duplicates. */
export type HeaderPairs = [name: string, value: string][];

export interface Endpoint {
  /** Public. Part of the URL you give to the webhook sender. */
  id: string;
  /** Secret. Needed to see or replay what was captured. */
  inspectKey: string;
  responseStatus: number;
  createdAt: number;
  expiresAt: number;
}

export interface RequestSummary {
  id: number;
  method: string;
  path: string;
  query: string;
  contentType: string | null;
  size: number;
  receivedAt: number;
}

export interface Body {
  /** `base64` when the bytes aren't valid UTF-8. */
  encoding: 'utf8' | 'base64';
  data: string;
}

export interface RequestDetail extends RequestSummary {
  headers: HeaderPairs;
  body: Body;
  ip: string;
  replays: Replay[];
}

export interface Replay {
  id: number;
  targetUrl: string;
  /** Null when no response came back; `error` says why. */
  status: number | null;
  durationMs: number;
  responseBody: string | null;
  error: string | null;
  createdAt: number;
}
