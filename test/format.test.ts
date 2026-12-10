import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { prettyJson, toCurl } from '../src/web/format.js';

describe('prettyJson', () => {
  it('lays JSON out the way JSON.stringify does', () => {
    const value = { a: [1, { b: null }], empty: {}, none: [], text: 'x: {"y"}, \\ "', nested: [[], [true]] };
    expect(prettyJson(JSON.stringify(value))).toBe(JSON.stringify(value, null, 2));
    expect(prettyJson(JSON.stringify(value, null, 7))).toBe(JSON.stringify(value, null, 2));
  });

  it('leaves numbers exactly as they were sent', () => {
    expect(prettyJson('{"id":12345678901234567890,"total":1.00}')).toBe(
      '{\n  "id": 12345678901234567890,\n  "total": 1.00\n}',
    );
  });

  it('returns null for anything that is not JSON', () => {
    expect(prettyJson('{oops')).toBeNull();
    expect(prettyJson('')).toBeNull();
  });
});

describe('toCurl', () => {
  it('quotes safely: a shell sees the original values', () => {
    const body = `it's $HOME \`whoami\` "quoted"\nline two`;
    const command = toCurl(
      { method: 'POST', query: 'a=1&b=2', headers: [['Host', 'x'], ['X-Note', "don't"]], body: { encoding: 'utf8', data: body } },
      'https://example.com/hook',
    );
    const args = execFileSync('sh', ['-c', `curl() { printf '%s\\0' "$@"; }; ${command}`])
      .toString()
      .split('\0')
      .slice(0, -1);
    expect(args).toEqual(['-X', 'POST', 'https://example.com/hook?a=1&b=2', '-H', "X-Note: don't", '--data-raw', body]);
  });
});
