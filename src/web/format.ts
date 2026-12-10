import type { RequestDetail } from '../shared/types.js';

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(ms: number): string {
  const units: [size: number, name: string][] = [
    [3_600_000, 'hour'],
    [60_000, 'minute'],
    [1000, 'second'],
  ];
  for (const [size, name] of units) {
    const count = Math.floor(ms / size);
    if (count >= 1) return `${count} ${name}${count === 1 ? '' : 's'}`;
  }
  return 'a moment';
}

export const formatTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Indents JSON without changing any of its values, or returns null if it isn't JSON.
 *
 * JSON.stringify(JSON.parse(text)) would quietly turn 1.00 into 1 and round
 * 64-bit ids, which is a nasty surprise in a debugging tool. So the parse is
 * only a validity check, and the original tokens are re-spaced as they are.
 */
export function prettyJson(text: string): string | null {
  try {
    JSON.parse(text);
  } catch {
    return null;
  }
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  let depth = 0;
  let output = '';
  const newline = () => `\n${'  '.repeat(depth)}`;
  tokens.forEach((token, i) => {
    const previous = tokens[i - 1];
    if (token === '}' || token === ']') {
      depth--;
      output += previous === '{' || previous === '[' ? token : newline() + token;
    } else if (token === ',') {
      output += token;
    } else if (token === ':') {
      output += ': ';
    } else {
      if (previous === ',' || previous === '{' || previous === '[') output += newline();
      output += token;
      if (token === '{' || token === '[') depth++;
    }
  });
  return output;
}

const CURL_SETS_THESE = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'accept-encoding']);

const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/** A command that sends the same request again from a terminal. */
export function toCurl(request: Pick<RequestDetail, 'method' | 'headers' | 'body' | 'query'>, url: string): string {
  const target = request.query ? `${url}?${request.query}` : url;
  const lines = [
    request.method === 'HEAD' ? `curl --head ${shellQuote(target)}` : `curl -X ${request.method} ${shellQuote(target)}`,
    ...request.headers
      .filter(([name]) => !CURL_SETS_THESE.has(name.toLowerCase()))
      .map(([name, value]) => `-H ${shellQuote(`${name}: ${value}`)}`),
  ];
  const { encoding, data } = request.body;
  if (data && encoding === 'utf8') lines.push(`--data-raw ${shellQuote(data)}`);
  if (data && encoding === 'base64') lines.push('--data-binary @-');
  const command = lines.join(' \\\n  ');
  return data && encoding === 'base64' ? `echo ${data} | base64 -d | ${command}` : command;
}
