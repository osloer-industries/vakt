import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RestrictedOutboundDestinationsFixtureSchema,
  RestrictedOutboundDestinationsSourceSchema,
  type RestrictedOutboundDestinationCase,
  type RestrictedOutboundDestinationsFixture,
  type RestrictedOutboundDestinationsSource,
} from "../schemas";
import { formatIpv4Dotted, ipv4SsrfEncodingRows } from "./outbound-ipv4-encodings";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../../../tests/fixtures");
const fixturePath = join(fixtureDir, "restricted-outbound-destinations.json");

export function expandRestrictedOutboundDestinationsSource(
  source: RestrictedOutboundDestinationsSource,
): RestrictedOutboundDestinationsFixture {
  const cases: RestrictedOutboundDestinationCase[] = [];

  for (const family of source.ipv4Families) {
    const [a, b, c, d] = family.octets;
    const canonical = formatIpv4Dotted(a, b, c, d);
    for (const { encoding, address } of ipv4SsrfEncodingRows(a, b, c, d)) {
      cases.push({
        id: `${family.idBase}-${encoding}`,
        category: family.category,
        canonical,
        encoding,
        address,
        expectBlocked: family.expectBlocked,
      });
    }
  }

  for (const literal of source.ipv6Literals) {
    cases.push({
      id: literal.id,
      category: literal.category,
      canonical: literal.address,
      encoding: "ipv6-literal",
      address: literal.address,
      expectBlocked: literal.expectBlocked,
    });
  }

  cases.push(...source.staticCases);

  return RestrictedOutboundDestinationsFixtureSchema.parse({
    version: 1,
    description: source.description,
    cases,
  });
}

export function loadRestrictedOutboundDestinationsFixture(): RestrictedOutboundDestinationsFixture {
  const raw: unknown = JSON.parse(readFileSync(fixturePath, "utf-8"));
  const source = RestrictedOutboundDestinationsSourceSchema.parse(raw);
  return expandRestrictedOutboundDestinationsSource(source);
}

export { fixturePath as restrictedOutboundDestinationsFixturePath };