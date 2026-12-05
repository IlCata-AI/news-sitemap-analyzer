import dns from 'node:dns';
import net from 'node:net';
import https from 'node:https';
import http from 'node:http';

/** True for loopback, private, link-local, CGNAT, multicast and unspecified addresses. */
export function isPrivateIp(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const version = net.isIP(addr);

  if (version === 4) return isPrivateIPv4(addr);

  if (version === 6) {
    if (addr === '::' || addr === '::1') return true;

    // IPv4-mapped in dotted form: ::ffff:127.0.0.1
    const dotted = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateIPv4(dotted[1]);

    // IPv4-mapped in hex form, as the WHATWG URL parser normalizes it: ::ffff:7f00:1
    const hex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return isPrivateIPv4([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
    }

    if (/^f[cd]/.test(addr)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(addr)) return true; // fe80::/10 link-local
    if (/^ff/.test(addr)) return true; // multicast
    return false;
  }

  // Not a valid IP address: refuse to treat it as public
  return true;
}

function isPrivateIPv4(addr: string): boolean {
  const [a, b] = addr.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/** Syntactic checks only: protocol, credentials, and literal IP / localhost hosts. */
export function isAllowedUrlShape(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (host === '' || host.toLowerCase() === 'localhost' || host.toLowerCase().endsWith('.localhost')) return false;
  if (net.isIP(host) && isPrivateIp(host)) return false;
  return true;
}

/**
 * DNS lookup that refuses private addresses. Used as the `lookup` of the HTTP agents,
 * so the check runs on the exact address the socket connects to (no DNS-rebinding gap).
 */
export const safeLookup: typeof dns.lookup = ((hostname: string, options: any, callback: any) => {
  dns.lookup(hostname, options, (err: any, address: any, family: any) => {
    if (err) return callback(err);
    const list: { address: string; family: number }[] = Array.isArray(address)
      ? address
      : [{ address, family }];
    if (list.some(entry => isPrivateIp(entry.address))) {
      return callback(new Error('Host resolves to a private or reserved address'));
    }
    if (Array.isArray(address)) return callback(null, address);
    return callback(null, address, family);
  });
}) as typeof dns.lookup;

export const safeHttpAgent = new http.Agent({ keepAlive: false, lookup: safeLookup });
export const safeHttpsAgent = new https.Agent({ keepAlive: false, lookup: safeLookup });
