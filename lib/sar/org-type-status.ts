// Which operating statuses fit each org type. A ski patrol is not a county or
// state SAR team, so the form doesn't offer those values for patrols, and the
// schema refuses them, so staff never see a patrol that claims to be county SAR.
// A patrol employed by its ski area has no value of its own: it picks "other"
// and describes itself, which is why "other" is a patrol's default.
//
// Plain strings, no db import: the client form (SarOrgFields) imports this too.
// The type-only imports are erased; tests/unit/sar-org-type-status.test.ts
// checks every value against the DB enums.

import type { operatingStatus, orgType } from "../db/schema";

export type OrgType = (typeof orgType.enumValues)[number];
export type OperatingStatus = (typeof operatingStatus.enumValues)[number];

export const OPERATING_STATUSES_BY_ORG_TYPE: Record<OrgType, readonly OperatingStatus[]> = {
  sar_team: ["county_sar", "state_sar", "501c3", "nonprofit", "volunteer_group", "other"],
  ski_patrol: ["other", "501c3", "nonprofit", "volunteer_group"],
};

/** How each operating status reads on the form, in the approvals queue and in
 *  the Participation Agreement's Schedule A. */
export const OPERATING_STATUS_LABEL: Record<OperatingStatus, string> = {
  county_sar: "County search & rescue",
  state_sar: "State search & rescue",
  "501c3": "501(c)(3) nonprofit",
  nonprofit: "Other nonprofit",
  volunteer_group: "Volunteer group",
  other: "Other",
};

export const ORG_TYPE_LABEL: Record<OrgType, string> = { sar_team: "Search and rescue team", ski_patrol: "Ski patrol" };

export function operatingStatusFitsOrgType(orgType: OrgType, operatingStatus: string): boolean {
  return (OPERATING_STATUSES_BY_ORG_TYPE[orgType] as readonly string[]).includes(operatingStatus);
}

/** The status a form starts on (or moves to, when a type change rules out the
 *  current one): the first in the type's list. */
export function defaultOperatingStatus(orgType: OrgType): OperatingStatus {
  return OPERATING_STATUSES_BY_ORG_TYPE[orgType][0]!;
}

export function isOrgType(v: string): v is OrgType {
  return Object.hasOwn(OPERATING_STATUSES_BY_ORG_TYPE, v);
}

/** `?type=ski_patrol` on /sar/new (the link sent to a resort) preselects a
 *  patrol; anything else is a SAR team, the form's usual default. */
export function orgTypeFromQuery(raw: string | string[] | undefined): OrgType {
  return raw === "ski_patrol" ? "ski_patrol" : "sar_team";
}
