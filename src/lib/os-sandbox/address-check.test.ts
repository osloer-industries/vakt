import { describe, expect, test } from "bun:test";
import { isRestrictedOutboundConnectHost } from "./address-check";
import { loadRestrictedOutboundDestinationsFixture } from "./restricted-destinations-fixture";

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
});