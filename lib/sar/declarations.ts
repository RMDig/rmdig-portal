import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { sarApplicationDeclarations, users } from "../db/schema";
import { APPLICATION_DECLARATION, declarationText } from "./application-declaration";

// The applicant's declaration as a record (AvServ plan 81, Application Part 2
// and 4): written in the same transaction as the application or resubmission
// it goes with, so one never lands without the other.

type Inserter = Pick<typeof db, "insert">;

/** Record the current declaration as ticked. The caller has checked, through
 *  applicationDeclarationSchema, that the page showed this version and every
 *  box was ticked. */
export async function recordDeclaration(
  tx: Inserter,
  input: { orgId: string; userId: string; occasion: "submitted" | "resubmitted"; applicantRole: string },
): Promise<void> {
  await tx.insert(sarApplicationDeclarations).values({
    orgId: input.orgId,
    userId: input.userId,
    occasion: input.occasion,
    applicantRole: input.applicantRole,
    declarationVersion: APPLICATION_DECLARATION.version,
    declarationText: declarationText(APPLICATION_DECLARATION),
  });
}

export interface DeclarationFact {
  applicantRole: string;
  occasion: "submitted" | "resubmitted";
  declarationVersion: number;
  declarationText: string;
  /** ISO time. */
  declaredAt: string;
  /** The applicant's email; null once their account is deleted. */
  applicantEmail: string | null;
}

/** Each org's latest declaration. An org that applied before declarations
 *  were recorded has none. */
export async function latestDeclarations(orgIds: string[]): Promise<Map<string, DeclarationFact>> {
  const out = new Map<string, DeclarationFact>();
  if (orgIds.length === 0) return out;
  const rows = await db
    .selectDistinctOn([sarApplicationDeclarations.orgId], {
      orgId: sarApplicationDeclarations.orgId,
      applicantRole: sarApplicationDeclarations.applicantRole,
      occasion: sarApplicationDeclarations.occasion,
      declarationVersion: sarApplicationDeclarations.declarationVersion,
      declarationText: sarApplicationDeclarations.declarationText,
      declaredAt: sarApplicationDeclarations.declaredAt,
      applicantEmail: users.email,
    })
    .from(sarApplicationDeclarations)
    .leftJoin(users, eq(users.id, sarApplicationDeclarations.userId))
    .where(inArray(sarApplicationDeclarations.orgId, orgIds))
    .orderBy(sarApplicationDeclarations.orgId, desc(sarApplicationDeclarations.declaredAt));
  for (const r of rows) {
    const { orgId, declaredAt, ...rest } = r;
    out.set(orgId, { ...rest, declaredAt: declaredAt.toISOString() });
  }
  return out;
}

/** The role this user gave last time for this org, to fill in on resubmit. */
export async function lastApplicantRole(orgId: string, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ applicantRole: sarApplicationDeclarations.applicantRole })
    .from(sarApplicationDeclarations)
    .where(and(eq(sarApplicationDeclarations.orgId, orgId), eq(sarApplicationDeclarations.userId, userId)))
    .orderBy(desc(sarApplicationDeclarations.declaredAt))
    .limit(1);
  return row?.applicantRole ?? null;
}
