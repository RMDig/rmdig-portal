import { describe, expect, it } from "vitest";

import { operatingStatus } from "@/lib/db/schema";
import { authorityDocRequired } from "@/lib/sar/authority-doc";

// AvServ plan 81 D3: required for county and state SAR and for every ski
// patrol, optional for the rest. tests/integration/sar-authority-doc.test.ts
// checks the database's CHECK says the same.
describe("authorityDocRequired", () => {
  it("requires it of county and state SAR teams only, among SAR teams", () => {
    const required = operatingStatus.enumValues.filter((s) => authorityDocRequired({ orgType: "sar_team", operatingStatus: s }));
    expect(required).toEqual(["county_sar", "state_sar"]);
  });

  it("requires it of every ski patrol, whatever its status", () => {
    for (const s of operatingStatus.enumValues) {
      expect(authorityDocRequired({ orgType: "ski_patrol", operatingStatus: s })).toBe(true);
    }
  });
});
