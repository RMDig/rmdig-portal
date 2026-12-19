import { asc, countDistinct, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { staffEmails } from "../auth/staff-recipients";
import { db } from "../db";
import { legalHoldKind, sarErasureHeldCopies, sarLegalHolds, sarOrgs, users } from "../db/schema";
import { portalUrl } from "../email/links";
import { formatMountainDate } from "../format/time";
import { sendLegalHoldsStaffEmail } from "../email/send";
import { logger } from "../logger";
import { reportProblem } from "../report-error";

// Legal holds on SAR orgs (AvServ plan 81 D4; sar_legal_holds in the schema
// says what each kind stops). Staff (rmdig_admin) set and release them on
// /admin/sar-legal-holds; every open hold is emailed to them each Monday, so a
// forgotten hold shows up instead of keeping data quietly.

export type LegalHoldKind = (typeof legalHoldKind.enumValues)[number];

export const LEGAL_HOLD_KIND_LABEL: Record<LegalHoldKind, string> = {
  retention: "Retention hold: no scheduled deletion",
  erasure: "Erasure hold: users' deletion requests keep this team's copies",
};

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Choose an organization.");
const reason = (what: string) => z.string().trim().min(1, `Enter the reason for the ${what}.`).max(1000);

/** Setting a hold: one or both kinds, with one reason. */
export const setLegalHoldSchema = z.object({
  orgId: uuid,
  kinds: z.array(z.enum(legalHoldKind.enumValues)).min(1, "Choose at least one kind of hold."),
  reason: reason("hold"),
});

export const releaseLegalHoldSchema = z.object({
  holdId: z.string().uuid(),
  releaseReason: reason("release"),
});

export interface LegalHoldRow {
  id: string;
  orgId: string;
  orgName: string;
  orgStatus: string;
  kind: LegalHoldKind;
  reason: string;
  setAt: Date;
  setBy: string | null;
  releasedAt: Date | null;
  releasedBy: string | null;
  releaseReason: string | null;
}

const setter = alias(users, "setter");
const releaser = alias(users, "releaser");

function holdsQuery() {
  return db
    .select({
      id: sarLegalHolds.id,
      orgId: sarLegalHolds.orgId,
      orgName: sarOrgs.name,
      orgStatus: sarOrgs.status,
      kind: sarLegalHolds.kind,
      reason: sarLegalHolds.reason,
      setAt: sarLegalHolds.setAt,
      setBy: setter.email,
      releasedAt: sarLegalHolds.releasedAt,
      releasedBy: releaser.email,
      releaseReason: sarLegalHolds.releaseReason,
    })
    .from(sarLegalHolds)
    .innerJoin(sarOrgs, eq(sarOrgs.id, sarLegalHolds.orgId))
    .leftJoin(setter, eq(setter.id, sarLegalHolds.setByUserId))
    .leftJoin(releaser, eq(releaser.id, sarLegalHolds.releasedByUserId));
}

export async function openLegalHolds(): Promise<LegalHoldRow[]> {
  return holdsQuery().where(isNull(sarLegalHolds.releasedAt)).orderBy(asc(sarLegalHolds.setAt));
}

export async function recentlyReleasedLegalHolds(limit = 20): Promise<LegalHoldRow[]> {
  return holdsQuery().where(isNotNull(sarLegalHolds.releasedAt)).orderBy(desc(sarLegalHolds.releasedAt)).limit(limit);
}

/** For each org, how many deletion requests' copies its erasure hold keeps
 *  (sar_erasure_held_copies not yet deleted): what a release deletes. */
export async function erasureHeldRequestCounts(): Promise<Map<string, number>> {
  const rows = await db
    .select({ orgId: sarErasureHeldCopies.orgId, requests: countDistinct(sarErasureHeldCopies.requestId) })
    .from(sarErasureHeldCopies)
    .where(isNull(sarErasureHeldCopies.deletedAt))
    .groupBy(sarErasureHeldCopies.orgId);
  return new Map(rows.map((r) => [r.orgId, r.requests]));
}

/** Every org a hold can be set on: any real org, whatever its status (a
 *  rejected or withdrawn one is where retention deletes). */
export async function holdableOrgs(): Promise<Array<{ id: string; name: string; status: string }>> {
  return db
    .select({ id: sarOrgs.id, name: sarOrgs.name, status: sarOrgs.status })
    .from(sarOrgs)
    .where(eq(sarOrgs.isDrill, false))
    .orderBy(asc(sarOrgs.name));
}

export interface LegalHoldDigestSummary {
  /** False on days other than Monday (UTC): the job runs daily so the cron
   *  watch sees it, and emails weekly. */
  digestDay: boolean;
  holds: number;
  sent: number;
  failed: number;
}

/** Monday's email to every rmdig admin listing each open hold. Nothing is
 *  sent when none is open. */
export async function runLegalHoldDigest(now: Date): Promise<LegalHoldDigestSummary> {
  if (now.getUTCDay() !== 1) return { digestDay: false, holds: 0, sent: 0, failed: 0 };
  const holds = await openLegalHolds();
  if (holds.length === 0) return { digestDay: true, holds: 0, sent: 0, failed: 0 };

  const staff = await staffEmails(["rmdig_admin"]);
  if (staff.length === 0) {
    reportProblem("sar.legal_holds.no_staff_to_notify", "No rmdig admin to send the open legal holds to", { holds: holds.length });
    return { digestDay: true, holds: holds.length, sent: 0, failed: 0 };
  }
  const params = {
    holds: holds.map((h) => ({ orgName: h.orgName, kind: LEGAL_HOLD_KIND_LABEL[h.kind], reason: h.reason, setAt: formatMountainDate(h.setAt), setBy: h.setBy })),
    pageUrl: portalUrl("/admin/sar-legal-holds"),
  };
  let sent = 0;
  let failed = 0;
  for (const email of staff) {
    try {
      await sendLegalHoldsStaffEmail(email, params);
      sent++;
    } catch (err) {
      failed++;
      logger.error({ event: "sar.legal_holds.digest_email_failed", to: email, err });
    }
  }
  return { digestDay: true, holds: holds.length, sent, failed };
}
