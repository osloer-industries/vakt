import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RestrictedOutboundDestinationsFixtureSchema,
  type RestrictedOutboundDestinationsFixture,
} from "../schemas";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../../../tests/fixtures");
const fixturePath = join(fixtureDir, "restricted-outbound-destinations.json");

export function loadRestrictedOutboundDestinationsFixture(): RestrictedOutboundDestinationsFixture {
  const raw: unknown = JSON.parse(readFileSync(fixturePath, "utf-8"));
  return RestrictedOutboundDestinationsFixtureSchema.parse(raw);
}

export { fixturePath as restrictedOutboundDestinationsFixturePath };