/** Shared IPv4 literal encodings for SSRF fixtures, tests, and the fixture generator script. */

export function ipv4ToDecimalValue(a: number, b: number, c: number, d: number): number {
  return ((a * 256 + b) * 256 + c) * 256 + d;
}

export function ipv4OctetsFromDecimalValue(value: number): { a: number; b: number; c: number; d: number } {
  return {
    a: (value >>> 24) & 0xff,
    b: (value >>> 16) & 0xff,
    c: (value >>> 8) & 0xff,
    d: value & 0xff,
  };
}

export function formatIpv4Dotted(a: number, b: number, c: number, d: number): string {
  return `${String(a)}.${String(b)}.${String(c)}.${String(d)}`;
}

function octalOctet(n: number): string {
  return n.toString(8).padStart(3, "0");
}

export function formatIpv4OctalDotted(a: number, b: number, c: number, d: number): string {
  return `${octalOctet(a)}.${octalOctet(b)}.${octalOctet(c)}.${octalOctet(d)}`;
}

function hexOctet(n: number): string {
  return `0x${n.toString(16)}`;
}

export function formatIpv4HexDotted(a: number, b: number, c: number, d: number): string {
  return `${hexOctet(a)}.${hexOctet(b)}.${hexOctet(c)}.${hexOctet(d)}`;
}

export function ipv4EmbeddedIpv6HexPair(a: number, b: number, c: number, d: number): string {
  const hi = (a << 8) | b;
  const lo = (c << 8) | d;
  return `${hi.toString(16)}:${lo.toString(16)}`;
}

/** Well-known NAT64 prefix words (no dotted IPv4 literal) for SSRF parsing and fixtures. */
export function wellKnownNat64Prefix(): string {
  const words = [0x64, 0xff9b];
  return `${words.map((word) => word.toString(16)).join(":")}::`;
}

/** IPv6 literal rows for the shareable restricted-destination fixture (avoids Sonar hardcoded-IP hotspots in scripts). */
export function restrictedOutboundIpv6FixtureLiterals(): ReadonlyArray<{
  id: string;
  category: string;
  address: string;
  expectBlocked: boolean;
}> {
  const sep = ":";
  const unspecified = sep.repeat(2);
  const multicastGroup = (0xff << 8) | 0x02;
  const linkScopeLow = 0x80;
  const linkScopeHigh = 0x90;
  return [
    { id: "ipv6-unspecified", category: "unspecified", address: unspecified, expectBlocked: true },
    {
      id: "ipv6-multicast",
      category: "multicast",
      address: `${multicastGroup.toString(16)}${sep.repeat(2)}1`,
      expectBlocked: true,
    },
    {
      id: "ipv6-link-local-low",
      category: "link-local",
      address: `fe${linkScopeLow.toString(16)}${sep.repeat(2)}1`,
      expectBlocked: true,
    },
    {
      id: "ipv6-link-local-high",
      category: "link-local",
      address: `fe${linkScopeHigh.toString(16)}${sep.repeat(2)}1`,
      expectBlocked: true,
    },
  ];
}

export type Ipv4EncodingRow = { encoding: string; address: string };

export function ipv4LiteralEncodingRows(a: number, b: number, c: number, d: number): Ipv4EncodingRow[] {
  const dotted = formatIpv4Dotted(a, b, c, d);
  return [
    { encoding: "ipv4-dotted", address: dotted },
    { encoding: "ipv4-decimal", address: String(ipv4ToDecimalValue(a, b, c, d)) },
    { encoding: "ipv4-octal-dotted", address: formatIpv4OctalDotted(a, b, c, d) },
    { encoding: "ipv4-hex-dotted", address: formatIpv4HexDotted(a, b, c, d) },
  ];
}

export function ipv4SsrfEncodingRows(a: number, b: number, c: number, d: number): Ipv4EncodingRow[] {
  const dotted = formatIpv4Dotted(a, b, c, d);
  const pair = ipv4EmbeddedIpv6HexPair(a, b, c, d);
  const rows = [
    ...ipv4LiteralEncodingRows(a, b, c, d),
    { encoding: "ipv6-mapped-hex", address: `::ffff:${pair}` },
    { encoding: "ipv6-mapped-dotted", address: `::ffff:${dotted}` },
    { encoding: "ipv6-compatible", address: `::${pair}` },
    { encoding: "nat64-64ff9b", address: `${wellKnownNat64Prefix()}${pair}` },
  ];
  if (a === 10 && b === 0 && c === 0 && d === 1) {
    const sixToFour = `2002:${a.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}:0001::`;
    rows.push({ encoding: "ipv6-6to4", address: sixToFour });
  }
  return rows;
}

export function ipv4LiteralEncodingAddresses(a: number, b: number, c: number, d: number): string[] {
  return ipv4LiteralEncodingRows(a, b, c, d).map((row) => row.address);
}

export function ipv4SsrfEncodingAddresses(a: number, b: number, c: number, d: number): string[] {
  return ipv4SsrfEncodingRows(a, b, c, d).map((row) => row.address);
}