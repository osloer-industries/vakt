import { describe, expect, test } from "bun:test";
import {
  assertOutboundConnectHostAllowed,
  isBlockedIpv4Octets,
  isRestrictedOutboundConnectHost,
  parseAllowedIpv4Octets,
} from "./address-check";
import { loadRestrictedOutboundDestinationsFixture } from "./restricted-destinations-fixture";

const GENERATED_CASE_CAP = 8;
const GENERATED_SEED = 0xa9fe_a9fe;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function ipv4ToDecimal(a: number, b: number, c: number, d: number): string {
  return String(((a * 256 + b) * 256 + c) * 256 + d);
}

function ipv4HexPair(a: number, b: number, c: number, d: number): string {
  const hi = (a << 8) | b;
  const lo = (c << 8) | d;
  return `${hi.toString(16)}:${lo.toString(16)}`;
}

function ipv4LiteralEncodings(a: number, b: number, c: number, d: number): string[] {
  const dotted = `${String(a)}.${String(b)}.${String(c)}.${String(d)}`;
  const octal = [a, b, c, d].map((o) => o.toString(8).padStart(3, "0")).join(".");
  const hex = [a, b, c, d].map((o) => `0x${o.toString(16)}`).join(".");
  return [dotted, ipv4ToDecimal(a, b, c, d), octal, hex];
}

function allEncodingsForOctets(a: number, b: number, c: number, d: number): string[] {
  const dotted = `${String(a)}.${String(b)}.${String(c)}.${String(d)}`;
  return [
    ...ipv4LiteralEncodings(a, b, c, d),
    `::ffff:${ipv4HexPair(a, b, c, d)}`,
    `::ffff:${dotted}`,
    `::${ipv4HexPair(a, b, c, d)}`,
    `64:ff9b::${ipv4HexPair(a, b, c, d)}`,
  ];
}

type OctetSampler = (rng: () => number) => { a: number; b: number; c: number; d: number };

const blockedOctetSamplers: OctetSampler[] = [
  () => ({ a: 127, b: 0, c: 0, d: 1 }),
  () => ({ a: 10, b: 0, c: 0, d: 1 }),
  (rng) => ({ a: 172, b: 16 + Math.floor(rng() * 16), c: Math.floor(rng() * 256), d: Math.floor(rng() * 256) }),
  (rng) => ({ a: 192, b: 168, c: Math.floor(rng() * 256), d: Math.floor(rng() * 256) }),
  (rng) => ({ a: 169, b: 254, c: Math.floor(rng() * 256), d: Math.floor(rng() * 256) }),
  (rng) => ({ a: 100, b: 64 + Math.floor(rng() * 64), c: Math.floor(rng() * 256), d: Math.floor(rng() * 256) }),
  () => ({ a: 0, b: 0, c: 0, d: 0 }),
];

describe("isBlockedIpv4Octets", () => {
  test("blocks RFC1918, loopback, metadata, CGNAT, and unspecified", () => {
    expect(isBlockedIpv4Octets(10, 0, 0, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(127, 0, 0, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(169, 254, 1, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(172, 16, 0, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(192, 168, 0, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(100, 64, 0, 1, 0)).toBe(true);
    expect(isBlockedIpv4Octets(100, 127, 255, 255, 0)).toBe(true);
    expect(isBlockedIpv4Octets(0, 0, 0, 0, 0)).toBe(true);
    expect(isBlockedIpv4Octets(8, 8, 8, 8, 0)).toBe(false);
  });
});

describe("parseAllowedIpv4Octets and assertOutboundConnectHostAllowed", () => {
  test("parses allowed dotted and encoded literals", () => {
    expect(parseAllowedIpv4Octets("8.8.8.8")).toEqual({ a: 8, b: 8, c: 8, d: 8 });
    expect(parseAllowedIpv4Octets("134744072")).toEqual({ a: 8, b: 8, c: 8, d: 8 });
  });

  test("throws on blocked literals via parse and assert helpers", () => {
    expect(() => parseAllowedIpv4Octets("10.0.0.1")).toThrow(/blocked outbound IP/);
    expect(() => assertOutboundConnectHostAllowed("::ffff:10.0.0.1")).toThrow(/blocked outbound IP/);
    expect(() => assertOutboundConnectHostAllowed("[fe80::1]")).toThrow(/blocked outbound IP/);
  });
});

describe("restricted outbound destination fixture", () => {
  const fixture = loadRestrictedOutboundDestinationsFixture();

  test("table: connect host restriction matches fixture expectBlocked", () => {
    const failures: string[] = [];
    for (const row of fixture.cases) {
      const blocked = isRestrictedOutboundConnectHost(row.address);
      if (blocked !== row.expectBlocked) {
        failures.push(
          `${row.id} address=${JSON.stringify(row.address)} expectedBlocked=${String(row.expectBlocked)} got=${String(blocked)}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  test("seeded generated blocked samples stay restricted across encodings", () => {
    const rng = mulberry32(GENERATED_SEED);
    for (const sample of blockedOctetSamplers) {
      for (let i = 0; i < GENERATED_CASE_CAP; i += 1) {
        const { a, b, c, d } = sample(rng);
        for (const address of allEncodingsForOctets(a, b, c, d)) {
          expect(isRestrictedOutboundConnectHost(address)).toBe(true);
        }
      }
    }
    const ipv6Samples = ["::", `fe8${Math.floor(rng() * 16).toString(16)}::${Math.floor(rng() * 0xffff).toString(16)}`];
    for (const address of ipv6Samples) {
      expect(isRestrictedOutboundConnectHost(address)).toBe(true);
    }
  });

  test("seeded generated public samples stay allowed", () => {
    const rng = mulberry32(GENERATED_SEED ^ 0xdead_beef);
    for (let i = 0; i < GENERATED_CASE_CAP; i += 1) {
      const a = 1 + Math.floor(rng() * 126);
      const b = Math.floor(rng() * 256);
      const c = Math.floor(rng() * 256);
      const d = 1 + Math.floor(rng() * 254);
      if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)) {
        continue;
      }
      for (const address of ipv4LiteralEncodings(a, b, c, d)) {
        expect(isRestrictedOutboundConnectHost(address)).toBe(false);
      }
    }
  });
});