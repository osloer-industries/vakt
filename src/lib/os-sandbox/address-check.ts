import { isIP } from "node:net";

const IPV4_DOTTED_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function octet(n: string): number {
  const value = Number(n);
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  return value;
}

export function isBlockedIpv4Octets(a: number, b: number, _c: number, _d: number): boolean {
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedIpv6Literal(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1") return true;
  if (lower.startsWith("fe80:")) return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  return false;
}

function dottedIpv4Blocked(ip: string): boolean {
  const m = IPV4_DOTTED_RE.exec(ip);
  if (!m) return false;
  const a = octet(m[1] ?? "");
  const b = octet(m[2] ?? "");
  const c = octet(m[3] ?? "");
  const d = octet(m[4] ?? "");
  return isBlockedIpv4Octets(a, b, c, d);
}

/**
 * Whether a proxy CONNECT/HTTP authority host string names a restricted destination.
 * Covers literal IP shapes only (hostname restriction happens after DNS in outbound-tcp).
 */
export function isRestrictedOutboundConnectHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase();
  const unbracketed =
    host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;

  const literalKind = isIP(unbracketed);
  if (literalKind === 4) {
    return dottedIpv4Blocked(unbracketed);
  }
  if (literalKind === 6) {
    return isBlockedIpv6Literal(unbracketed);
  }
  return false;
}