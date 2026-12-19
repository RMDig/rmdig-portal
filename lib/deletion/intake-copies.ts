import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import { readShareLog, type ShareLogResult } from "../avserv/share-log";
import { avservNodes } from "../avserv/sar-teams";
import { db } from "../db";
import { sarAlertAcks, sarApprovalDecisions, sarErasureHeldCopies, sarIntakeMessages, sarLegalHolds, sarOrgs } from "../db/schema";
import { logger } from "../logger";

// An erasure reaches the portal's copies of the account's data (plan 33
// §6.9, F6), found from every node's data_share_log (sar_feeds.md §4):
//
// - Alerts. Each intake message about an alert carries AvServ's alert id,
//   `<subject>:<teamId>` (sardispatch), and the log names the subject and
//   team of each dispatch made for the account.
// - Approval decisions (plan 33 9.8). Each time a confirm-first team's list
//   showed the account, the log names the team and the acceptance id. A
//   decision is only ever made from that list, so every decision's acceptance
//   was logged. The log keeps 365 days (plan 41 §10.4): a decision on an
//   acceptance no team has viewed for a year isn't found.
//
// The log outlives the erasure (it is the record of whom to tell), so this
// runs once every node reports the account erased: never while an erasure is
// held behind a live check-out, whose alert a team may still be working.
//
// Drill dispatches count too: a drill team's copy still carries a real
// login's name. Feed and area-map reads leave no copy here.
//
// A team under an erasure hold (sar_legal_holds, AvServ plan 81 D4) keeps its
// copies: they're left, counted, and named in the completion note, so the
// record of the request says what was kept and why. Each kept copy is also
// written to sar_erasure_held_copies, and releasing the hold deletes them
// (deleteReleasedHoldCopies): the request is usually completed by then.

export interface AlertKey {
  orgId: string;
  alertId: string;
}

export interface AcceptanceKey {
  orgId: string;
  acceptanceId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The (team, alert id) and (team, acceptance id) pairs the account's
 *  disclosures name, from every node's log. Pure. A node that didn't answer
 *  makes it incomplete: it may name alerts or acceptances no other node did. */
export function copyKeysFromShareLog(results: ShareLogResult[]): {
  alerts: AlertKey[];
  acceptances: AcceptanceKey[];
  unavailable: Array<{ node: string; code: string }>;
} {
  const alerts = new Map<string, AlertKey>();
  const acceptances = new Map<string, AcceptanceKey>();
  for (const r of results) {
    if (!r.ok) continue;
    for (const i of r.items) {
      if (i.kind !== "dispatch" && i.kind !== "approval_request") continue;
      // A team id that isn't a uuid can't be one of our orgs (and would fail
      // the column's cast): it's off-contract, so it's logged, never matched.
      if (!UUID.test(i.teamId)) {
        logger.error({ event: "deletion.intake_copies.bad_team_id", node: r.node, teamId: i.teamId });
        continue;
      }
      if (i.kind === "dispatch") {
        const alertId = `${i.subject}:${i.teamId}`;
        alerts.set(`${i.teamId}|${alertId}`, { orgId: i.teamId, alertId });
      } else {
        acceptances.set(`${i.teamId}|${i.subject}`, { orgId: i.teamId, acceptanceId: i.subject });
      }
    }
  }
  return {
    alerts: [...alerts.values()],
    acceptances: [...acceptances.values()],
    unavailable: results.flatMap((r) => (r.ok ? [] : [{ node: r.node, code: r.code }])),
  };
}

export type IntakeCopiesResult =
  | {
      status: "complete" | "incomplete";
      alerts: number;
      messagesDeleted: number;
      acksDeleted: number;
      decisionsDeleted: number;
      unavailable: Array<{ node: string; code: string }>;
      /** Teams under an erasure hold whose copies were kept. */
      held: Array<{ orgId: string; name: string; alerts: number; acceptances: number }>;
    }
  | { status: "error"; error: string };

/** Delete the portal's copies of an erased account's data: every intake
 *  message about its alerts (their team emails go with them), every ack, and
 *  every team's approval decision on it. Idempotent, so a status re-check
 *  finishes what an incomplete run left. */
export async function deleteIntakeCopies(accountId: string, requestId: string): Promise<IntakeCopiesResult> {
  const nodes = avservNodes();
  if (nodes.length === 0) {
    logger.error({ event: "deletion.intake_copies.no_avserv_nodes", requestId });
    return { status: "error", error: "No AvAI servers are configured, so the portal's copies can't be found." };
  }
  const found = copyKeysFromShareLog(await Promise.all(nodes.map((n) => readShareLog(n, accountId))));
  const { unavailable } = found;
  for (const u of unavailable) logger.error({ event: "deletion.intake_copies.node_failed", requestId, node: u.node, code: u.code });
  if (unavailable.length === nodes.length) {
    return { status: "error", error: "No AvAI server answered for the share log, so the portal's copies weren't found. Re-check the status to try again." };
  }

  // Teams under an erasure hold keep their copies. The holds are read inside
  // the transaction and locked (FOR SHARE): a release waits for this to
  // commit, then deletes what it recorded, so no kept copy outlives its hold.
  const teamIds = [...new Set([...found.alerts, ...found.acceptances].map((k) => k.orgId))];
  const { held, alerts, messagesDeleted, acksDeleted, decisionsDeleted } = await db.transaction(async (tx) => {
    const heldTeams = teamIds.length
      ? await tx
          .select({ orgId: sarLegalHolds.orgId, name: sarOrgs.name })
          .from(sarLegalHolds)
          .innerJoin(sarOrgs, eq(sarOrgs.id, sarLegalHolds.orgId))
          .where(and(inArray(sarLegalHolds.orgId, teamIds), eq(sarLegalHolds.kind, "erasure"), isNull(sarLegalHolds.releasedAt)))
          .for("share", { of: sarLegalHolds })
      : [];
    const heldIds = new Set(heldTeams.map((t) => t.orgId));
    const keptRows = [
      ...found.alerts.filter((k) => heldIds.has(k.orgId)).map((k) => ({ requestId, orgId: k.orgId, kind: "alert" as const, copyKey: k.alertId })),
      ...found.acceptances.filter((k) => heldIds.has(k.orgId)).map((k) => ({ requestId, orgId: k.orgId, kind: "acceptance" as const, copyKey: k.acceptanceId })),
    ];
    // A re-check writes the same rows again: the unique key makes it a no-op.
    if (keptRows.length) await tx.insert(sarErasureHeldCopies).values(keptRows).onConflictDoNothing();
    const alerts = found.alerts.filter((k) => !heldIds.has(k.orgId));
    const deleted = await deleteCopies(
      tx,
      alerts,
      found.acceptances.filter((k) => !heldIds.has(k.orgId)),
    );
    const held = heldTeams.map((t) => ({
      orgId: t.orgId,
      name: t.name,
      alerts: found.alerts.filter((k) => k.orgId === t.orgId).length,
      acceptances: found.acceptances.filter((k) => k.orgId === t.orgId).length,
    }));
    return { held, alerts, ...deleted };
  });
  for (const h of held) logger.warn({ event: "deletion.intake_copies.held", requestId, orgId: h.orgId, alerts: h.alerts, acceptances: h.acceptances });
  const status = unavailable.length ? "incomplete" : "complete";
  logger.info({ event: "deletion.intake_copies.deleted", requestId, status, alerts: alerts.length, messagesDeleted, acksDeleted, decisionsDeleted, held: held.length });
  return { status, alerts: alerts.length, messagesDeleted, acksDeleted, decisionsDeleted, unavailable, held };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface CopiesDeleted {
  messagesDeleted: number;
  acksDeleted: number;
  decisionsDeleted: number;
}

/** Delete the intake messages and acks of each alert, and the approval
 *  decision on each acceptance, by team. */
async function deleteCopies(tx: Tx, alerts: AlertKey[], acceptances: AcceptanceKey[]): Promise<CopiesDeleted> {
  // Each OR list is narrowed by team first, so it only filters a few rows.
  const match = <K extends { orgId: string }>(keys: K[], orgId: PgColumn, id: PgColumn, idOf: (k: K) => string) =>
    and(inArray(orgId, [...new Set(keys.map((k) => k.orgId))]), or(...keys.map((k) => and(eq(orgId, k.orgId), eq(id, idOf(k))))));
  let messagesDeleted = 0;
  let acksDeleted = 0;
  let decisionsDeleted = 0;
  if (alerts.length) {
    const m = await tx
      .delete(sarIntakeMessages)
      .where(match(alerts, sarIntakeMessages.orgId, sarIntakeMessages.alertId, (k) => k.alertId))
      .returning({ id: sarIntakeMessages.messageId });
    const a = await tx
      .delete(sarAlertAcks)
      .where(match(alerts, sarAlertAcks.orgId, sarAlertAcks.alertId, (k) => k.alertId))
      .returning({ id: sarAlertAcks.alertId });
    messagesDeleted = m.length;
    acksDeleted = a.length;
  }
  if (acceptances.length) {
    const d = await tx
      .delete(sarApprovalDecisions)
      .where(match(acceptances, sarApprovalDecisions.orgId, sarApprovalDecisions.acceptanceId, (k) => k.acceptanceId))
      .returning({ id: sarApprovalDecisions.id });
    decisionsDeleted = d.length;
  }
  return { messagesDeleted, acksDeleted, decisionsDeleted };
}

export interface ReleasedHoldCopies extends CopiesDeleted {
  /** Deletion requests whose kept copies went. */
  requests: number;
}

/** Releasing a team's erasure hold: delete every copy it kept for a deletion
 *  request, and stamp the rows. Runs in the release's own transaction, so the
 *  hold can't end with its copies still here. */
export async function deleteReleasedHoldCopies(tx: Tx, orgId: string, now: Date): Promise<ReleasedHoldCopies> {
  const kept = await tx
    .update(sarErasureHeldCopies)
    .set({ deletedAt: now })
    .where(and(eq(sarErasureHeldCopies.orgId, orgId), isNull(sarErasureHeldCopies.deletedAt)))
    .returning({ requestId: sarErasureHeldCopies.requestId, kind: sarErasureHeldCopies.kind, copyKey: sarErasureHeldCopies.copyKey });
  const alerts = kept.filter((k) => k.kind === "alert").map((k) => ({ orgId, alertId: k.copyKey }));
  const acceptances = kept.filter((k) => k.kind === "acceptance").map((k) => ({ orgId, acceptanceId: k.copyKey }));
  // The same key can be kept for two requests: delete it once.
  const unique = <T,>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];
  const deleted = await deleteCopies(tx, unique(alerts, (a) => a.alertId), unique(acceptances, (a) => a.acceptanceId));
  return { ...deleted, requests: new Set(kept.map((k) => k.requestId)).size };
}

const n = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** The portal's line for the completion note. */
export function intakeCopiesNoteText(r: IntakeCopiesResult): string {
  if (r.status === "error") return `Portal: alert copies NOT deleted (${r.error})`;
  const what = `deleted ${n(r.messagesDeleted, "intake message")} and ${n(r.acksDeleted, "ack")} for ${n(r.alerts, "alert")}, and ${n(r.decisionsDeleted, "approval decision")}`;
  const kept = r.held.length
    ? ` KEPT under an erasure hold: ${r.held.map((h) => `${h.name} (${n(h.alerts, "alert")}, ${n(h.acceptances, "approval request")})`).join(", ")}.`
    : "";
  return r.status === "complete"
    ? `Portal: ${what} (share log read from every node).${kept}`
    : `Portal: ${what}, but ${r.unavailable.map((u) => `${u.node} (${u.code})`).join(", ")} didn't answer: re-check the status to finish.${kept}`;
}
