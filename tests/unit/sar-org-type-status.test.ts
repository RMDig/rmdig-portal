import { describe, expect, it } from "vitest";

import { operatingStatus, orgType } from "@/lib/db/schema";
import {
  defaultOperatingStatus,
  isOrgType,
  OPERATING_STATUSES_BY_ORG_TYPE,
  operatingStatusFitsOrgType,
  orgTypeFromQuery,
} from "@/lib/sar/org-type-status";

describe("operating statuses by org type", () => {
  it("covers every org type, and only offers statuses the DB enum holds", () => {
    expect(Object.keys(OPERATING_STATUSES_BY_ORG_TYPE).sort()).toEqual([...orgType.enumValues].sort());
    for (const statuses of Object.values(OPERATING_STATUSES_BY_ORG_TYPE)) {
      for (const s of statuses) expect(operatingStatus.enumValues).toContain(s);
    }
  });

  it("offers a SAR team every status", () => {
    expect([...OPERATING_STATUSES_BY_ORG_TYPE.sar_team].sort()).toEqual([...operatingStatus.enumValues].sort());
  });

  it("never lets a ski patrol claim county or state SAR, and always leaves it 'other'", () => {
    expect(operatingStatusFitsOrgType("ski_patrol", "county_sar")).toBe(false);
    expect(operatingStatusFitsOrgType("ski_patrol", "state_sar")).toBe(false);
    expect(operatingStatusFitsOrgType("ski_patrol", "other")).toBe(true);
    expect(operatingStatusFitsOrgType("sar_team", "county_sar")).toBe(true);
    expect(operatingStatusFitsOrgType("sar_team", "made_up")).toBe(false);
  });

  it("starts a patrol on 'other' (a resort-employed patrol has no value of its own)", () => {
    expect(defaultOperatingStatus("ski_patrol")).toBe("other");
    expect(defaultOperatingStatus("sar_team")).toBe("county_sar");
  });

  it("recognizes only the real org types", () => {
    expect(isOrgType("ski_patrol")).toBe(true);
    expect(isOrgType("sar_team")).toBe(true);
    expect(isOrgType("fire_department")).toBe(false);
    expect(isOrgType("toString")).toBe(false);
  });
});

describe("orgTypeFromQuery (/sar/new?type=)", () => {
  it("preselects a patrol only for exactly ski_patrol", () => {
    expect(orgTypeFromQuery("ski_patrol")).toBe("ski_patrol");
    expect(orgTypeFromQuery(undefined)).toBe("sar_team");
    expect(orgTypeFromQuery("sar_team")).toBe("sar_team");
    expect(orgTypeFromQuery("SKI_PATROL")).toBe("sar_team");
    expect(orgTypeFromQuery(["ski_patrol", "ski_patrol"])).toBe("sar_team");
  });
});
