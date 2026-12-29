import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ipv4SsrfEncodingRows } from "../src/lib/os-sandbox/outbound-ipv4-encodings";
import type { RestrictedOutboundDestinationsFixture } from "../src/lib/schemas";

const cases: RestrictedOutboundDestinationsFixture["cases"] = [];

function addIpv4Family(opts: {
  idBase: string;
  category: string;
  a: number;
  b: number;
  c: number;
  d: number;
  expectBlocked: boolean;
}): void {
  const { idBase, category, a, b, c, d, expectBlocked } = opts;
  const canonical = `${String(a)}.${String(b)}.${String(c)}.${String(d)}`;
  for (const { encoding, address } of ipv4SsrfEncodingRows(a, b, c, d)) {
    cases.push({
      id: `${idBase}-${encoding}`,
      category,
      canonical,
      encoding,
      address,
      expectBlocked,
    });
  }
}

addIpv4Family({ idBase: "metadata-aws", category: "link-local-metadata", a: 169, b: 254, c: 169, d: 254, expectBlocked: true });
addIpv4Family({ idBase: "loopback", category: "loopback", a: 127, b: 0, c: 0, d: 1, expectBlocked: true });
addIpv4Family({ idBase: "rfc1918-10", category: "rfc1918", a: 10, b: 0, c: 0, d: 1, expectBlocked: true });
addIpv4Family({ idBase: "rfc1918-172", category: "rfc1918", a: 172, b: 16, c: 0, d: 1, expectBlocked: true });
addIpv4Family({ idBase: "rfc1918-192", category: "rfc1918", a: 192, b: 168, c: 1, d: 1, expectBlocked: true });
addIpv4Family({ idBase: "cgnat-10064", category: "cgnat", a: 100, b: 64, c: 0, d: 1, expectBlocked: true });
addIpv4Family({ idBase: "unspecified", category: "unspecified", a: 0, b: 0, c: 0, d: 0, expectBlocked: true });

const ipv6Only: Array<[string, string, string]> = [
  ["ipv6-unspecified", "unspecified", "::"],
  ["ipv6-multicast", "multicast", "ff02::1"],
  ["ipv6-link-local-low", "link-local", "fe80::1"],
  ["ipv6-link-local-high", "link-local", "fe90::1"],
];
for (const [id, category, address] of ipv6Only) {
  cases.push({
    id,
    category,
    canonical: address,
    encoding: "ipv6-literal",
    address,
    expectBlocked: true,
  });
}

const publicCases: Array<[string, string, string]> = [
  ["public-dns-google", "public", "8.8.8.8"],
  ["public-example-ipv4", "public", "93.184.216.34"],
  ["public-hostname", "public", "example.com"],
];
for (const [id, category, address] of publicCases) {
  cases.push({
    id,
    category,
    canonical: address,
    encoding: address.includes(".") ? "ipv4-dotted" : "hostname",
    address,
    expectBlocked: false,
  });
}

const fixture: RestrictedOutboundDestinationsFixture = {
  version: 1,
  description:
    "Outbound proxy must refuse these destination encodings (SSRF). Shareable with homeexchange-mcp and expat-onboarding-agent.",
  cases,
};

const out = join(import.meta.dir, "../tests/fixtures/restricted-outbound-destinations.json");
writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`, "utf-8");
console.log(`Wrote ${String(cases.length)} cases to ${out}`);