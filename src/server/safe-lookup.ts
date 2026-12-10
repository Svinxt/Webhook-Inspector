import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';

export class BlockedAddressError extends Error {
  readonly code = 'EBLOCKED';
  constructor(address: string) {
    super(`${address} is on a private or reserved network`);
  }
}

/** True only for ordinary public addresses. Loopback, RFC 1918, link-local and the like are all false. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  // process() unwraps IPv4-mapped IPv6, so ::ffff:127.0.0.1 is judged as 127.0.0.1.
  return ipaddr.process(address).range() === 'unicast';
}

/**
 * A dns.lookup replacement that refuses to resolve to private addresses.
 *
 * Checking here, as the socket is being opened, means the address we check is
 * the address we connect to. Resolving first and connecting afterwards would
 * let a hostname change its answer in between (DNS rebinding).
 */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, '', 0);
    const blocked = addresses.find(({ address }) => !isPublicAddress(address));
    if (blocked) return callback(new BlockedAddressError(blocked.address), '', 0);
    if (options.all) return callback(null, addresses);
    const [first] = addresses;
    callback(null, first!.address, first!.family);
  });
};

/** Sockets skip the lookup when the host is already an IP, so those need their own check. */
export function assertPublicIfLiteral(url: URL): void {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw new BlockedAddressError(host);
}
