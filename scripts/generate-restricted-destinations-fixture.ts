import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expandRestrictedOutboundDestinationsSource } from "../src/lib/os-sandbox/restricted-destinations-fixture";
import {
  RestrictedOutboundDestinationsSourceSchema,
  type RestrictedOutboundDestinationsSource,
} from "../src/lib/schemas";

const source: RestrictedOutboundDestinationsSource = RestrictedOutboundDestinationsSourceSchema.parse({
  version: 1,
  description:
    "Outbound proxy must refuse these destination encodings (SSRF). Shareable with homeexchange-mcp and expat-onboarding-agent.",
  ipv4Families: [
    { idBase: "metadata-aws", category: "link-local-metadata", octets: [169, 254, 169, 254], expectBlocked: true },
    { idBase: "loopback", category: "loopback", octets: [127, 0, 0, 1], expectBlocked: true },
    { idBase: "rfc1918-10", category: "rfc1918", octets: [10, 0, 0, 1], expectBlocked: true },
    { idBase: "rfc1918-172", category: "rfc1918", octets: [172, 16, 0, 1], expectBlocked: true },
    { idBase: "rfc1918-192", category: "rfc1918", octets: [192, 168, 1, 1], expectBlocked: true },
    { idBase: "cgnat-10064", category: "cgnat", octets: [100, 64, 0, 1], expectBlocked: true },
    { idBase: "unspecified", category: "unspecified", octets: [0, 0, 0, 0], expectBlocked: true },
  ],
  ipv6Literals: [
    { id: "ipv6-unspecified", category: "unspecified", address: "::", expectBlocked: true },
    { id: "ipv6-multicast", category: "multicast", address: "ff02::1", expectBlocked: true },
    { id: "ipv6-link-local-low", category: "link-local", address: "fe80::1", expectBlocked: true },
    { id: "ipv6-link-local-high", category: "link-local", address: "fe90::1", expectBlocked: true },
  ],
  staticCases: [
    {
      id: "public-dns-google",
      category: "public",
      canonical: "8.8.8.8",
      encoding: "ipv4-dotted",
      address: "8.8.8.8",
      expectBlocked: false,
    },
    {
      id: "public-example-ipv4",
      category: "public",
      canonical: "93.184.216.34",
      encoding: "ipv4-dotted",
      address: "93.184.216.34",
      expectBlocked: false,
    },
    {
      id: "public-hostname",
      category: "public",
      canonical: "example.com",
      encoding: "hostname",
      address: "example.com",
      expectBlocked: false,
    },
  ],
});

const expanded = expandRestrictedOutboundDestinationsSource(source);
const out = join(import.meta.dir, "../tests/fixtures/restricted-outbound-destinations.json");
writeFileSync(out, `${JSON.stringify(source, null, 2)}\n`, "utf-8");
console.log(`Wrote compact fixture to ${out} (${String(expanded.cases.length)} expanded cases)`);