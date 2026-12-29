import { isDeepStrictEqual } from 'node:util';

type Row = Record<string, unknown>;

export function socksOutbound(provider: string, host: string, port: number, username?: string | null, password?: string | null): Row {
  if (provider === 'sui') return {
    type: 'socks', server: host, server_port: port, version: '5',
    ...(username ? { username, password: password || '' } : {}),
  };
  const server = { address: host, port, ...(username ? { users: [{ user: username, pass: password || '' }] } : {}) };
  return { protocol: 'socks', settings: { servers: [server] } };
}

export const personalTag = (tag: unknown) => typeof tag === 'string' && /^personal-vpn[0-9a-f]{24}$/.test(tag);

export function outboundMatches(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((v, i) => outboundMatches(actual[i], v))
    );
  if (expected && typeof expected === "object")
    return Boolean(
      actual &&
        typeof actual === "object" &&
        Object.entries(expected).every(([k, v]) =>
          outboundMatches((actual as Row)[k], v),
        ),
    );
  return isDeepStrictEqual(actual, expected);
}
