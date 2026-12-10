export interface Config {
  port: number;
  host: string;
  databasePath: string;
  /** How long an endpoint and everything it captured is kept. */
  endpointTtlMs: number;
  maxBodyBytes: number;
  /** Older requests are dropped once an endpoint holds this many. */
  maxRequestsPerEndpoint: number;
  /** Permits replays to localhost and private networks. Keep off in public deployments. */
  allowPrivateTargets: boolean;
  /** Trust X-Forwarded-For. Turn on only behind a proxy you control. */
  trustProxy: boolean;
  logLevel: string;
}

export const defaults: Config = {
  port: 3000,
  host: '0.0.0.0',
  databasePath: 'data/inspector.db',
  endpointTtlMs: 48 * 60 * 60 * 1000,
  maxBodyBytes: 1024 * 1024,
  maxRequestsPerEndpoint: 500,
  allowPrivateTargets: false,
  trustProxy: false,
  logLevel: 'info',
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: positiveInt(env, 'PORT', defaults.port),
    host: env.HOST ?? defaults.host,
    databasePath: env.DATABASE_PATH ?? defaults.databasePath,
    endpointTtlMs: positiveInt(env, 'ENDPOINT_TTL_HOURS', defaults.endpointTtlMs / 3_600_000) * 3_600_000,
    maxBodyBytes: positiveInt(env, 'MAX_BODY_BYTES', defaults.maxBodyBytes),
    maxRequestsPerEndpoint: positiveInt(env, 'MAX_REQUESTS_PER_ENDPOINT', defaults.maxRequestsPerEndpoint),
    allowPrivateTargets: env.ALLOW_PRIVATE_TARGETS === 'true',
    trustProxy: env.TRUST_PROXY === 'true',
    logLevel: env.LOG_LEVEL ?? defaults.logLevel,
  };
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive whole number, got "${raw}"`);
  }
  return value;
}
