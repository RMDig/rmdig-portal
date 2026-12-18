import type { AgreementAcceptanceFact, AgreementScheduleRow, SarCapabilitySetting } from "../../db/schema";
import { CAPABILITIES } from "../terms-rules";
import { OPERATING_STATUS_LABEL, ORG_TYPE_LABEL, type OperatingStatus, type OrgType } from "../org-type-status";
import type { ParticipationAgreement } from "./types";

// What the signer is shown, composed into one string so its sha256 is the
// fingerprint of exactly that (AvServ plan 81 §4). Pure and client-safe:
// the page, the action and the tests compose it alike.

export const TEAM_NAME_TOKEN = "«Team name»";

/** The team's details Schedule A shows. */
export interface ScheduleAFacts {
  name: string;
  orgType: OrgType;
  operatingStatus: OperatingStatus;
  operatingStatusOther: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  acceptanceMode: "open" | "confirm_first";
  maxActiveCheckouts: number | null;
  oncallEmail: string | null;
  oncallEmailVerified: boolean;
  /** The latest published terms; null when none is published. */
  terms: { version: number; capabilities: SarCapabilitySetting[] } | null;
}

/** Schedule A as the portal shows it (owner 2026-12-18: a snapshot of the
 *  team's settings at acceptance; changing them later needs no new one). */
export function scheduleARows(f: ScheduleAFacts): AgreementScheduleRow[] {
  const status = OPERATING_STATUS_LABEL[f.operatingStatus] + (f.operatingStatus === "other" && f.operatingStatusOther ? ` (${f.operatingStatusOther})` : "");
  const rows: AgreementScheduleRow[] = [
    { item: "Organization name", answer: f.name },
    { item: "Type", answer: ORG_TYPE_LABEL[f.orgType] },
    { item: "Operating status", answer: status },
    { item: "Contact person, email, phone", answer: [f.contactName, f.contactEmail, f.contactPhone ?? "no phone given"].join(", ") },
    { item: "Service area", answer: "Drawn in the portal" },
    { item: "Approval mode", answer: f.acceptanceMode === "open" ? "Open" : "Confirm-first" },
    { item: "Limit of open check-outs", answer: f.maxActiveCheckouts === null ? "None" : String(f.maxActiveCheckouts) },
  ];
  const chosen = new Set(f.terms?.capabilities.map((c) => c.name) ?? []);
  for (const c of CAPABILITIES.filter((c) => c.offered)) {
    rows.push({
      item: c.label,
      answer: f.terms === null ? "No published terms yet" : chosen.has(c.name) ? `Yes (terms version ${f.terms.version})` : `No (terms version ${f.terms.version})`,
    });
  }
  rows.push({
    item: "Mailbox for alert emails",
    answer: f.oncallEmail === null ? "None" : `${f.oncallEmail} (${f.oncallEmailVerified ? "verified" : "not verified yet"})`,
  });
  return rows;
}

const withName = (s: string, name: string) => s.split(TEAM_NAME_TOKEN).join(name);

export interface ComposedAgreement {
  /** The Agreement with the team's name in it, then Schedule A (markdown). */
  body: string;
  /** The sentence beside the box the signer ticks. */
  assent: string;
  /** Everything shown, in order: what the fingerprint covers. */
  text: string;
}

/** What the signer is shown. Line endings are \n. */
export function composeAgreement(agreement: ParticipationAgreement, teamName: string, schedule: AgreementScheduleRow[]): ComposedAgreement {
  const rows = schedule.map((r) => `- ${r.item}: ${r.answer}`).join("\n");
  const body = `${withName(agreement.text, teamName).replace(/\r\n/g, "\n").trimEnd()}\n\n## Schedule A: Team details\n\n${rows}\n`;
  const assent = withName(agreement.assent, teamName);
  return { body, assent, text: `${body}\n## Acceptance\n\n${assent}\n` };
}

/** Checklist item 5, from the fact. Pure. */
export function judgeAgreement(fact: AgreementAcceptanceFact): { status: "pass" | "fail"; detail: string } {
  if (fact.currentVersion === null) return { status: "fail", detail: "No Participation Agreement is published yet (counsel's text, plan 81 P7)" };
  if (fact.accepted === null) return { status: "fail", detail: `The team hasn't accepted the Participation Agreement (version ${fact.currentVersion})` };
  if (fact.accepted.version !== fact.currentVersion) {
    return { status: "fail", detail: `The team accepted version ${fact.accepted.version}; version ${fact.currentVersion} is current and not accepted yet` };
  }
  return {
    status: "pass",
    detail: `Version ${fact.accepted.version} accepted by ${fact.accepted.signerName}, ${fact.accepted.signerTitle}`,
  };
}
