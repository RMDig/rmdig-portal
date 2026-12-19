import { and, eq, isNull, sql } from "drizzle-orm";

import { deleteProofDoc } from "../blob/upload";
import { db } from "../db";
import { sarProofDeletions, sarReplacedProofFiles } from "../db/schema";
import { logger } from "../logger";
import { reportError, reportProblem } from "../report-error";

// Proof-document retention (AvServ plan 81 §3, P5), as the Team Application
// tells applicants: "1 year after a rejection. For an approved team, while the
// Agreement is in force and for 3 years after it ends. Then deleted." The
// Agreement ends when the team is withdrawn: leaving and termination both end
// once the last bound check-out has, which is when staff withdraw it (owner,
// 2026-12-18). A suspension doesn't end it, so a suspended team's proof stays.
//
// Daily (app/api/cron/sar-proof-retention). Both files go from Blob, then the
// org's URLs are cleared and proof_deleted_at stamped, with one
// sar_proof_deletions row per file. An org under a retention hold is skipped
// and counted. A failed Blob delete is counted and retried the next day, and
// pages once it has been failing for PAGE_AFTER_DAYS: never skipped quietly.
//
// The same run deletes each file a resubmission replaced (recorded by
// migration 0052's trigger in sar_replaced_proof_files): it's no longer the
// proof on file, so nothing keeps it, unless the org is under a retention hold.

export const KEEP_YEARS = { rejected: 1, withdrawn: 3 } as const;
export const PAGE_AFTER_DAYS = 3;
const DAY_MS = 86_400_000;

export interface ProofRetentionRow {
  id: string;
  status: "rejected" | "withdrawn";
  proofDocUrl: string | null;
  authorityDocUrl: string | null;
  /** When the org last entered its current status (sar_org_status_log). */
  clockStartedAt: Date | null;
  failingSince: Date | null;
  held: boolean;
}

export type ProofRetentionDecision =
  | { action: "wait" }
  | { action: "no_clock" }
  | { action: "held"; reason: Reason; clockStartedAt: Date }
  | { action: "delete"; reason: Reason; clockStartedAt: Date };

type Reason = "rejected" | "agreement_ended";

/** Whether this org's proof is due for deletion now. Pure. Calendar years, so
 *  a rejection on 2026-02-28 is due on 2027-02-28. */
export function proofRetentionDecision(row: ProofRetentionRow, now: Date): ProofRetentionDecision {
  if (!row.clockStartedAt) return { action: "no_clock" };
  const due = new Date(row.clockStartedAt);
  due.setUTCFullYear(due.getUTCFullYear() + KEEP_YEARS[row.status]);
  if (due > now) return { action: "wait" };
  const reason: Reason = row.status === "rejected" ? "rejected" : "agreement_ended";
  return row.held ? { action: "held", reason, clockStartedAt: row.clockStartedAt } : { action: "delete", reason, clockStartedAt: row.clockStartedAt };
}

export interface ProofRetentionSummary {
  /** Orgs whose proof was due this run, held or not. */
  due: number;
  orgsDeleted: number;
  filesDeleted: number;
  /** Due, but under a retention hold: kept. */
  heldSkipped: number;
  /** Due, but a Blob delete failed: retried tomorrow. */
  failed: number;
  /** Of those, failing for PAGE_AFTER_DAYS or more: paged. */
  paged: number;
  /** A rejected or withdrawn org with no status-log row to start the clock. */
  noClock: number;
}

export async function runProofRetention(now: Date): Promise<ProofRetentionSummary> {
  const rows = (await db.execute(sql`
    SELECT o.id, o.status, o.proof_doc_url AS "proofDocUrl", o.authority_doc_url AS "authorityDocUrl",
           o.proof_delete_failing_since AS "failingSince",
           (SELECT max(l.created_at) FROM sar_org_status_log l WHERE l.org_id = o.id AND l.to_status = o.status) AS "clockStartedAt",
           EXISTS (SELECT 1 FROM sar_legal_holds h WHERE h.org_id = o.id AND h.kind = 'retention' AND h.released_at IS NULL) AS held
    FROM sar_orgs o
    WHERE NOT o.is_drill AND o.proof_deleted_at IS NULL AND o.status IN ('rejected', 'withdrawn')
      AND (o.proof_doc_url IS NOT NULL OR o.authority_doc_url IS NOT NULL)`)) as unknown as RawRow[];

  const summary: ProofRetentionSummary = { due: 0, orgsDeleted: 0, filesDeleted: 0, heldSkipped: 0, failed: 0, paged: 0, noClock: 0 };
  for (const raw of rows) {
    const row = parseRow(raw);
    const decision = proofRetentionDecision(row, now);
    if (decision.action === "wait") continue;
    if (decision.action === "no_clock") {
      summary.noClock++;
      reportProblem("sar.proof_retention.no_clock", "A rejected or withdrawn SAR org has no status-log row, so its proof retention can't be placed", {
        orgId: row.id,
        status: row.status,
      });
      continue;
    }
    summary.due++;
    // Re-read the hold just before deleting: one set since the read must win.
    if (decision.action === "held" || (await retentionHeld(row.id))) {
      summary.heldSkipped++;
      logger.info({ event: "sar.proof_retention.held", orgId: row.id, reason: decision.reason });
      continue;
    }
    const outcome = await deleteOrgProof(row, decision.reason, decision.clockStartedAt, now);
    if (outcome.ok) {
      summary.orgsDeleted++;
      summary.filesDeleted += outcome.files;
    } else {
      summary.failed++;
      if (outcome.paged) summary.paged++;
    }
  }
  if (summary.heldSkipped > 0) logger.info({ event: "sar.proof_retention.held_skipped", count: summary.heldSkipped });
  return summary;
}

interface RawRow {
  id: string;
  status: "rejected" | "withdrawn";
  proofDocUrl: string | null;
  authorityDocUrl: string | null;
  failingSince: Date | string | null;
  clockStartedAt: Date | string | null;
  held: boolean;
}

// Raw SQL hands timestamps back as strings or Dates depending on the driver path.
const toDate = (v: Date | string | null): Date | null => (v === null ? null : v instanceof Date ? v : new Date(v));

function parseRow(r: RawRow): ProofRetentionRow {
  return { ...r, clockStartedAt: toDate(r.clockStartedAt), failingSince: toDate(r.failingSince) };
}

async function retentionHeld(orgId: string): Promise<boolean> {
  const [r] = (await db.execute(sql`
    SELECT EXISTS (SELECT 1 FROM sar_legal_holds WHERE org_id = ${orgId} AND kind = 'retention' AND released_at IS NULL) AS held`)) as unknown as Array<{
    held: boolean;
  }>;
  return r?.held === true;
}

type DeleteOutcome = { ok: true; files: number } | { ok: false; paged: boolean };

async function deleteOrgProof(row: ProofRetentionRow, reason: Reason, clockStartedAt: Date, now: Date): Promise<DeleteOutcome> {
  const files = [
    { file: "organization" as const, url: row.proofDocUrl },
    { file: "authority" as const, url: row.authorityDocUrl },
  ].filter((f): f is { file: "organization" | "authority"; url: string } => f.url !== null);

  try {
    for (const f of files) await deleteProofDoc(f.url);
  } catch (err) {
    return recordFailure(row, now, err);
  }

  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE sar_orgs SET proof_doc_url = NULL, authority_doc_url = NULL, proof_deleted_at = ${now.toISOString()}::timestamptz,
               proof_delete_failing_since = NULL, proof_delete_failures = 0
        WHERE id = ${row.id} AND proof_deleted_at IS NULL`);
      await tx.insert(sarProofDeletions).values(files.map((f) => ({ orgId: row.id, file: f.file, reason, clockStartedAt, deletedAt: now })));
    });
  } catch (err) {
    // The files are gone but the row still names them: tomorrow's run deletes
    // again (a no-op) and records it. Loud now, because the record is behind.
    reportError("sar.proof_retention.record_failed", err, { orgId: row.id });
    return { ok: false, paged: true };
  }
  for (const f of files) logger.info({ event: "sar.proof_retention.deleted", orgId: row.id, file: f.file, reason });
  return { ok: true, files: files.length };
}

async function recordFailure(row: ProofRetentionRow, now: Date, err: unknown): Promise<DeleteOutcome> {
  const since = row.failingSince ?? now;
  try {
    await db.execute(sql`
      UPDATE sar_orgs SET proof_delete_failing_since = coalesce(proof_delete_failing_since, ${now.toISOString()}::timestamptz),
             proof_delete_failures = proof_delete_failures + 1
      WHERE id = ${row.id}`);
  } catch (writeErr) {
    reportError("sar.proof_retention.failure_not_recorded", writeErr, { orgId: row.id });
  }
  const page = now.getTime() - since.getTime() >= PAGE_AFTER_DAYS * DAY_MS;
  if (page) {
    reportError("sar.proof_retention.delete_failing", err, { orgId: row.id, failingSince: since.toISOString(), days: PAGE_AFTER_DAYS });
  } else {
    logger.error({ event: "sar.proof_retention.delete_failed", orgId: row.id, failingSince: since.toISOString(), err });
  }
  return { ok: false, paged: page };
}

export interface ReplacedProofSummary {
  /** Replaced files not yet deleted, held or not. */
  pending: number;
  deleted: number;
  /** The org is under a retention hold: kept. */
  heldSkipped: number;
  /** A Blob delete or its record failed: retried tomorrow. */
  failed: number;
  /** Of those, failing for PAGE_AFTER_DAYS or more: paged. */
  paged: number;
}

interface ReplacedRow {
  id: string;
  orgId: string;
  file: "organization" | "authority";
  url: string;
  replacedAt: Date;
  failingSince: Date | null;
  held: boolean;
}

export async function runReplacedProofDeletion(now: Date): Promise<ReplacedProofSummary> {
  const rows = (await db.execute(sql`
    SELECT f.id, f.org_id AS "orgId", f.file, f.url, f.replaced_at AS "replacedAt", f.delete_failing_since AS "failingSince",
           EXISTS (SELECT 1 FROM sar_legal_holds h WHERE h.org_id = f.org_id AND h.kind = 'retention' AND h.released_at IS NULL) AS held
    FROM sar_replaced_proof_files f
    WHERE f.deleted_at IS NULL
    ORDER BY f.replaced_at`)) as unknown as Array<Omit<ReplacedRow, "replacedAt" | "failingSince"> & { replacedAt: Date | string; failingSince: Date | string | null }>;

  const summary: ReplacedProofSummary = { pending: rows.length, deleted: 0, heldSkipped: 0, failed: 0, paged: 0 };
  for (const raw of rows) {
    const row: ReplacedRow = { ...raw, replacedAt: toDate(raw.replacedAt)!, failingSince: toDate(raw.failingSince) };
    // Re-read the hold just before deleting: one set since the read must win.
    if (row.held || (await retentionHeld(row.orgId))) {
      summary.heldSkipped++;
      continue;
    }
    const outcome = await deleteReplaced(row, now);
    if (outcome.ok) summary.deleted++;
    else {
      summary.failed++;
      if (outcome.paged) summary.paged++;
    }
  }
  if (summary.heldSkipped > 0) logger.info({ event: "sar.proof_retention.replaced_held_skipped", count: summary.heldSkipped });
  return summary;
}

async function deleteReplaced(row: ReplacedRow, now: Date): Promise<{ ok: true } | { ok: false; paged: boolean }> {
  try {
    await deleteProofDoc(row.url);
    await db.transaction(async (tx) => {
      await tx
        .update(sarReplacedProofFiles)
        .set({ deletedAt: now, deleteFailingSince: null })
        .where(and(eq(sarReplacedProofFiles.id, row.id), isNull(sarReplacedProofFiles.deletedAt)));
      await tx.insert(sarProofDeletions).values({ orgId: row.orgId, file: row.file, reason: "replaced", clockStartedAt: row.replacedAt, deletedAt: now });
    });
  } catch (err) {
    // A failed record after a good delete is retried the same way: deleting a
    // file that's already gone succeeds (deleteProofDoc).
    const since = row.failingSince ?? now;
    try {
      await db
        .update(sarReplacedProofFiles)
        .set({ deleteFailingSince: since, deleteFailures: sql`${sarReplacedProofFiles.deleteFailures} + 1` })
        .where(eq(sarReplacedProofFiles.id, row.id));
    } catch (writeErr) {
      reportError("sar.proof_retention.replaced_failure_not_recorded", writeErr, { orgId: row.orgId, replacedId: row.id });
    }
    const page = now.getTime() - since.getTime() >= PAGE_AFTER_DAYS * DAY_MS;
    const context = { orgId: row.orgId, replacedId: row.id, file: row.file, failingSince: since.toISOString() };
    if (page) reportError("sar.proof_retention.replaced_delete_failing", err, { ...context, days: PAGE_AFTER_DAYS });
    else logger.error({ event: "sar.proof_retention.replaced_delete_failed", ...context, err });
    return { ok: false, paged: page };
  }
  logger.info({ event: "sar.proof_retention.deleted", orgId: row.orgId, file: row.file, reason: "replaced" });
  return { ok: true };
}
