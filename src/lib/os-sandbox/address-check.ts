import { isIP } from "node:net";

const IPV4_DOTTED_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function octetDecimal(n: string): number {
  const value = Number(n);
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  return value;
}

function octetOctal(n: string): number {
  if (!/^[0-7]+$/.test(n)) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  const value = Number.parseInt(n, 8);
  if (value < 0 || value > 255) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  return value;
}

function octetHex(n: string): number {
  const raw = n.toLowerCase().startsWith("0x") ? n.slice(2) : n;
  if (!/^[0-9a-f]{1,2}$/i.test(raw)) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  const value = Number.parseInt(raw, 16);
  if (value < 0 || value > 255) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  return value;
}

export function isBlockedIpv4Octets(a: number, b: number, _c: number, _d: number): boolean {
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function ipv4OctetsBlocked(a: number, b: number, c: number, d: number): boolean {
  return isBlockedIpv4Octets(a, b, c, d);
}

export function stripOptionalIpv6Brackets(rawHost: string): string {
  const host = rawHost.trim().toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function parseDottedIpv4(host: string, parseOctet: (part: string) => number): { a: number; b: number; c: number; d: number } | null {
  const m = IPV4_DOTTED_RE.exec(host);
  if (!m) return null;
  try {
    return {
      a: parseOctet(m[1] ?? ""),
      b: parseOctet(m[2] ?? ""),
      c: parseOctet(m[3] ?? ""),
      d: parseOctet(m[4] ?? ""),
    };
  } catch {
    return null;
  }
}

function parseHexDottedIpv4(host: string): { a: number; b: number; c: number; d: number } | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  if (!parts.every((p) => /^0x[0-9a-f]{1,2}$/i.test(p))) return null;
  try {
    return {
      a: octetHex(parts[0] ?? ""),
      b: octetHex(parts[1] ?? ""),
      c: octetHex(parts[2] ?? ""),
      d: octetHex(parts[3] ?? ""),
    };
  } catch {
    return null;
  }
}

function parseOctalDottedIpv4(host: string): { a: number; b: number; c: number; d: number } | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  if (!parts.every((p) => /^[0-7]+$/.test(p))) return null;
  try {
    return {
      a: octetOctal(parts[0] ?? ""),
      b: octetOctal(parts[1] ?? ""),
      c: octetOctal(parts[2] ?? ""),
      d: octetOctal(parts[3] ?? ""),
    };
  } catch {
    return null;
  }
}

function parseIpv4HexPair(pair: string): { a: number; b: number; c: number; d: number } | null {
  const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(pair);
  if (!m) return null;
  const hi = Number.parseInt(m[1] ?? "", 16);
  const lo = Number.parseInt(m[2] ?? "", 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi > 0xffff || lo > 0xffff) {
    return null;
  }
  return {
    a: (hi >>> 8) & 0xff,
    b: hi & 0xff,
    c: (lo >>> 8) & 0xff,
    d: lo & 0xff,
  };
}

function parseIpv4EmbeddedInIpv6Literal(host: string): { a: number; b: number; c: number; d: number } | null {
  const lower = host.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const tail = lower.slice("::ffff:".length);
    const dotted = parseDottedIpv4(tail, octetDecimal);
    if (dotted) return dotted;
    return parseIpv4HexPair(tail);
  }
  if (lower.startsWith("64:ff9b::")) {
    return parseIpv4HexPair(lower.slice("64:ff9b::".length));
  }
  if (lower.startsWith("::") && !lower.startsWith("::ffff:")) {
    const tail = lower.slice(2);
    if (!tail.includes(".")) {
      return parseIpv4HexPair(tail);
    }
  }
  return null;
}

function isBlockedNativeIpv6Literal(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
    return true;
  }
  if (lower.startsWith("ff")) return true;
  return true;
}

function parseDecimalIpv4(host: string): { a: number; b: number; c: number; d: number } | null {
  if (!/^\d+$/.test(host)) return null;
  const value = Number(host);
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) return null;
  return {
    a: (value >>> 24) & 0xff,
    b: (value >>> 16) & 0xff,
    c: (value >>> 8) & 0xff,
    d: value & 0xff,
  };
}

function parseIpv4OctetsFromHost(host: string): { a: number; b: number; c: number; d: number } | null {
  const unbracketed = stripOptionalIpv6Brackets(host);
  if (isIP(unbracketed) === 4) {
    return parseDottedIpv4(unbracketed, octetDecimal);
  }
  const decimalForm = parseDecimalIpv4(unbracketed);
  if (decimalForm) return decimalForm;
  const hexDotted = parseHexDottedIpv4(unbracketed);
  if (hexDotted) return hexDotted;
  const octalDotted = parseOctalDottedIpv4(unbracketed);
  if (octalDotted) return octalDotted;
  const decimalDotted = parseDottedIpv4(unbracketed, octetDecimal);
  if (decimalDotted) return decimalDotted;
  return null;
}

/**
 * Whether a proxy CONNECT/HTTP authority host string names a restricted destination.
 * Hostnames without a recognizable forbidden literal shape are not restricted here.
 */
export function isRestrictedOutboundConnectHost(rawHost: string): boolean {
  const unbracketed = stripOptionalIpv6Brackets(rawHost);
  const embedded = parseIpv4EmbeddedInIpv6Literal(unbracketed);
  if (embedded) {
    return ipv4OctetsBlocked(embedded.a, embedded.b, embedded.c, embedded.d);
  }
  const literalKind = isIP(unbracketed);
  if (literalKind === 6) {
    return isBlockedNativeIpv6Literal(unbracketed);
  }
  const octets = parseIpv4OctetsFromHost(unbracketed);
  if (octets) {
    return ipv4OctetsBlocked(octets.a, octets.b, octets.c, octets.d);
  }
  return false;
}

export function assertOutboundConnectHostAllowed(rawHost: string): void {
  if (isRestrictedOutboundConnectHost(rawHost)) {
    throw new Error("vakt: blocked outbound IP");
  }
}

export function parseAllowedIpv4Octets(rawHost: string): { a: number; b: number; c: number; d: number } {
  const octets = parseIpv4OctetsFromHost(rawHost);
  if (!octets) {
    throw new Error("vakt: invalid ipv4");
  }
  if (ipv4OctetsBlocked(octets.a, octets.b, octets.c, octets.d)) {
    throw new Error("vakt: blocked outbound IP");
  }
  return octets;
}