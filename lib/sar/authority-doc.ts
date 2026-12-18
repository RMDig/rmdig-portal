// Proof of authority (AvServ plan 81 §3, D3): who must upload one. A county or
// state SAR team shows that its governing body or sheriff's office stands
// behind it, and a ski patrol that its ski area consents to it taking part.
// For a volunteer nonprofit it's optional: many can't get such a document.
//
// The database holds the same rule (sar_orgs_authority_when_required), which
// also lets a rejected or withdrawn org go without one; the forms and actions
// only ever deal with applications, so this asks the type and status alone.
// No server-only imports: the application form uses this too.

import type { OperatingStatus, OrgType } from "./org-type-status";

export function authorityDocRequired(org: { orgType: OrgType; operatingStatus: OperatingStatus | string }): boolean {
  return org.orgType === "ski_patrol" || org.operatingStatus === "county_sar" || org.operatingStatus === "state_sar";
}
