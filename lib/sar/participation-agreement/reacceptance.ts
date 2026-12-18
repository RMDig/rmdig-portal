import { and, eq, inArray } from "drizzle-orm";

import { db } from "../../db";
import { sarOrgs } from "../../db/schema";
import { logger } from "../../logger";
import { reportProblem } from "../../report-error";
import { agreementFacts, currentParticipationAgreement } from "./index";

// A new Participation Agreement version asks every team taking part to accept
// it again. What happens to a team that doesn't is counsel's question, so
// until it is answered the portal pages staff each day and changes nothing
// (AvServ plan 81 §4). Its admins see a notice on the team's pages.
//
// Taking part: approved, leaving or suspended (the Agreement ends only at
// withdrawn; owner 2026-12-18). A team under review can't be approved without
// the current version, so it isn't paged. Drill teams aren't gated (owner
// 2026-12-18), so they aren't paged either.

const TAKING_PART = ["approved", "leaving", "suspended"] as const;

export interface ReacceptanceSummary {
  currentVersion: number | null;
  teams: number;
  notAccepted: number;
}

export async function runAgreementReacceptanceCheck(): Promise<ReacceptanceSummary> {
  const current = currentParticipationAgreement();
  if (!current) return { currentVersion: null, teams: 0, notAccepted: 0 };

  const teams = await db
    .select({ id: sarOrgs.id, name: sarOrgs.name, status: sarOrgs.status })
    .from(sarOrgs)
    .where(and(eq(sarOrgs.isDrill, false), inArray(sarOrgs.status, [...TAKING_PART])));
  const facts = await agreementFacts(teams.map((t) => t.id));
  const behind = teams.filter((t) => facts.get(t.id)!.accepted?.version !== current.version);

  if (behind.length > 0) {
    const list = behind.map((t) => ({ orgId: t.id, name: t.name, status: t.status, acceptedVersion: facts.get(t.id)!.accepted?.version ?? null }));
    logger.warn({ event: "sar.agreement.not_reaccepted", version: current.version, teams: list });
    reportProblem(
      "sar.agreement.not_reaccepted",
      `${behind.length} SAR team${behind.length === 1 ? " hasn't" : "s haven't"} accepted Participation Agreement version ${current.version}`,
      { version: current.version, teams: list },
    );
  }
  return { currentVersion: current.version, teams: teams.length, notAccepted: behind.length };
}
