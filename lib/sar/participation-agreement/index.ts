import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

import { sha256Hex } from "../../agreement/present";
import { env } from "../../env";
import { db } from "../../db";
import { sarAgreementAcceptances, sarOrgs, sarOrgTerms, type AgreementAcceptanceFact } from "../../db/schema";
import type { ScheduleAFacts } from "./compose";
import { E2E_FIXTURE_PARTICIPATION_AGREEMENT } from "./fixture";
import { PUBLISHED_PARTICIPATION_AGREEMENT } from "./published";
import type { ParticipationAgreement } from "./types";

export * from "./compose";
export { sha256Hex };
export type { ParticipationAgreement } from "./types";

// The Participation Agreement the portal presents, and the teams' acceptances
// of it (AvServ plan 81 §4). Server-only.

function fixtureSeamOn(): boolean {
  // Both flags, as lib/agreement: a stray E2E_AGREEMENT_FIXTURE can never
  // surface test text against a real AvServ.
  return env.E2E_AGREEMENT_FIXTURE === "1" && (env.AVSERV_BASE_URL ?? "").startsWith("mock://");
}

/** The version this build presents, or null while none is published. */
export function currentParticipationAgreement(): ParticipationAgreement | null {
  if (PUBLISHED_PARTICIPATION_AGREEMENT) return PUBLISHED_PARTICIPATION_AGREEMENT;
  if (fixtureSeamOn()) return E2E_FIXTURE_PARTICIPATION_AGREEMENT;
  return null;
}

/** Each team's latest acceptance (of any version), in one query. */
export async function agreementFacts(orgIds: string[]): Promise<Map<string, AgreementAcceptanceFact>> {
  const currentVersion = currentParticipationAgreement()?.version ?? null;
  const out = new Map<string, AgreementAcceptanceFact>();
  if (orgIds.length === 0) return out;
  const rows = await db
    .selectDistinctOn([sarAgreementAcceptances.orgId], {
      orgId: sarAgreementAcceptances.orgId,
      version: sarAgreementAcceptances.agreementVersion,
      acceptedAt: sarAgreementAcceptances.acceptedAt,
      signerName: sarAgreementAcceptances.signerName,
      signerTitle: sarAgreementAcceptances.signerTitle,
    })
    .from(sarAgreementAcceptances)
    .where(inArray(sarAgreementAcceptances.orgId, orgIds))
    .orderBy(sarAgreementAcceptances.orgId, desc(sarAgreementAcceptances.acceptedAt));
  for (const id of orgIds) {
    const r = rows.find((x) => x.orgId === id);
    out.set(id, {
      currentVersion,
      accepted: r ? { version: r.version, acceptedAt: r.acceptedAt.toISOString(), signerName: r.signerName, signerTitle: r.signerTitle } : null,
    });
  }
  return out;
}

/** The team's details Schedule A shows, read fresh. Null when no such org. */
export async function scheduleAFacts(orgId: string): Promise<ScheduleAFacts | null> {
  const [org] = await db
    .select({
      name: sarOrgs.name,
      orgType: sarOrgs.orgType,
      operatingStatus: sarOrgs.operatingStatus,
      operatingStatusOther: sarOrgs.operatingStatusOther,
      contactName: sarOrgs.contactName,
      contactEmail: sarOrgs.contactEmail,
      contactPhone: sarOrgs.contactPhone,
      acceptanceMode: sarOrgs.acceptanceMode,
      maxActiveCheckouts: sarOrgs.maxActiveCheckouts,
      oncallEmail: sarOrgs.oncallEmail,
      oncallEmailVerifiedAt: sarOrgs.oncallEmailVerifiedAt,
    })
    .from(sarOrgs)
    .where(eq(sarOrgs.id, orgId))
    .limit(1);
  if (!org) return null;
  const [terms] = await db
    .select({ version: sarOrgTerms.version, capabilities: sarOrgTerms.capabilities })
    .from(sarOrgTerms)
    .where(and(eq(sarOrgTerms.orgId, orgId), eq(sarOrgTerms.status, "published"), isNotNull(sarOrgTerms.version)))
    .orderBy(desc(sarOrgTerms.version))
    .limit(1);
  const { oncallEmailVerifiedAt, ...rest } = org;
  return {
    ...rest,
    oncallEmailVerified: oncallEmailVerifiedAt !== null,
    terms: terms && terms.version !== null ? { version: terms.version, capabilities: terms.capabilities } : null,
  };
}
