import { sql } from "drizzle-orm";

import { db } from "../db";
import { logger } from "../logger";

// Retention for the portal's own copy of SAR team alerts (owner decision
// 2026-10-05, in counsel tranche 1 as a working decision), matching AvServ's
// team feed: an alert's position and planned route are removed 24 hours after
// it ends, and the alert, its follow-ups and its "received" record 90 days
// after it ends. The views of the alerts page and map are kept 12 months, like
// AvServ's disclosure record. An alert "ends" with its all-clear or retraction;
// one that never ends is kept, and flagged after 30 days so a lost follow-up
// can't hold data quietly.
//
// An org under a retention hold (sar_legal_holds, AvServ plan 81 D4) loses
// nothing here: not its positions, alert copies, acks, test alerts or view
// logs. What the hold kept is counted, so the run says so.

export const POSITION_HOURS = 24;
export const ALERT_DAYS = 90;
export const VIEW_LOG_DAYS = 365;
export const STALE_OPEN_DAYS = 30;

export interface SarRetentionSummary {
  positionsRemoved: number;
  alertMessagesDeleted: number;
  /** Test messages (sar_test_alert.md), which never end: kept ALERT_DAYS from receipt. */
  testMessagesDeleted: number;
  /** Test alert records (sar_test_alerts), ALERT_DAYS from when staff sent them. */
  testAlertsDeleted: number;
  acksDeleted: number;
  viewLogsDeleted: number;
  staleOpenAlerts: number;
  /** Orgs under an open retention hold. */
  heldOrgs: number;
  /** Rows (and positions) this run would have removed but the holds kept. */
  heldRowsSkipped: number;
}

// The orgs whose records nothing here may delete.
const HELD = sql`(SELECT org_id FROM sar_legal_holds WHERE kind = 'retention' AND released_at IS NULL)`;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

// When each alert ended: the latest all-clear or retraction received for it.
const ENDED = sql`
  SELECT alert_id, org_id, max(sent_at) AS ended_at
  FROM sar_intake_messages
  WHERE kind IN ('all_clear', 'disregard')
  GROUP BY alert_id, org_id`;

export async function runSarRetention(now: Date): Promise<SarRetentionSummary> {
  // Bound as ISO strings: the driver takes no Date parameters in raw SQL.
  const positionCut = new Date(now.getTime() - POSITION_HOURS * HOUR_MS);
  const alertCut = new Date(now.getTime() - ALERT_DAYS * DAY_MS);
  const viewCut = new Date(now.getTime() - VIEW_LOG_DAYS * DAY_MS);
  const staleCut = new Date(now.getTime() - STALE_OPEN_DAYS * DAY_MS);

  const summary = await db.transaction(async (tx) => {
    const positions = await tx.execute(sql`
      WITH ended AS (${ENDED})
      UPDATE sar_intake_messages m
      SET payload = jsonb_set(jsonb_set(m.payload, '{alert,lastFix}', 'null'::jsonb), '{alert,plannedRoute}', 'null'::jsonb)
      FROM ended e
      WHERE m.alert_id = e.alert_id AND m.org_id = e.org_id
        AND m.kind IN ('overdue', 'send_help')
        AND e.ended_at < ${positionCut.toISOString()}::timestamptz
        AND m.org_id NOT IN ${HELD}
        AND (coalesce(m.payload->'alert'->'lastFix', 'null'::jsonb) <> 'null'::jsonb
          OR coalesce(m.payload->'alert'->'plannedRoute', 'null'::jsonb) <> 'null'::jsonb)
      RETURNING 1`);
    // Acks first: the messages they hang off decide which alerts have ended.
    const acks = await tx.execute(sql`
      WITH ended AS (${ENDED})
      DELETE FROM sar_alert_acks a USING ended e
      WHERE a.alert_id = e.alert_id AND a.org_id = e.org_id AND e.ended_at < ${alertCut.toISOString()}::timestamptz
        AND a.org_id NOT IN ${HELD}
      RETURNING 1`);
    const messages = await tx.execute(sql`
      WITH ended AS (${ENDED})
      DELETE FROM sar_intake_messages m USING ended e
      WHERE m.alert_id = e.alert_id AND m.org_id = e.org_id AND e.ended_at < ${alertCut.toISOString()}::timestamptz
        AND m.org_id NOT IN ${HELD}
      RETURNING 1`);
    // A test never ends and holds nothing about a user: it goes ALERT_DAYS
    // after it arrived, so the checklist's record outlives the beta review.
    const tests = await tx.execute(sql`
      DELETE FROM sar_intake_messages WHERE kind = 'test' AND received_at < ${alertCut.toISOString()}::timestamptz
        AND org_id NOT IN ${HELD}
      RETURNING 1`);
    // What each node reported and what the team proved: the approval's
    // checklist keeps what it showed, so this goes on the same clock.
    const testAlerts = await tx.execute(sql`
      DELETE FROM sar_test_alerts WHERE requested_at < ${alertCut.toISOString()}::timestamptz AND org_id NOT IN ${HELD}
      RETURNING 1`);
    const alertViews = await tx.execute(
      sql`DELETE FROM sar_alert_view_log WHERE viewed_at < ${viewCut.toISOString()}::timestamptz AND org_id NOT IN ${HELD} RETURNING 1`,
    );
    const mapViews = await tx.execute(
      sql`DELETE FROM sar_map_view_log WHERE viewed_at < ${viewCut.toISOString()}::timestamptz AND org_id NOT IN ${HELD} RETURNING 1`,
    );
    // What the holds kept: everything above that is now left for a held org.
    const held = await tx.execute<{ orgs: number; rows: number }>(sql`
      WITH ended AS (${ENDED}), held AS ${HELD}
      SELECT (SELECT count(*) FROM held)::int AS orgs,
        ((SELECT count(*) FROM sar_intake_messages m JOIN ended e ON m.alert_id = e.alert_id AND m.org_id = e.org_id
           WHERE m.org_id IN (SELECT org_id FROM held) AND m.kind IN ('overdue', 'send_help')
             AND e.ended_at < ${positionCut.toISOString()}::timestamptz
             AND (coalesce(m.payload->'alert'->'lastFix', 'null'::jsonb) <> 'null'::jsonb
               OR coalesce(m.payload->'alert'->'plannedRoute', 'null'::jsonb) <> 'null'::jsonb))
       + (SELECT count(*) FROM sar_alert_acks a JOIN ended e ON a.alert_id = e.alert_id AND a.org_id = e.org_id
           WHERE a.org_id IN (SELECT org_id FROM held) AND e.ended_at < ${alertCut.toISOString()}::timestamptz)
       + (SELECT count(*) FROM sar_intake_messages m JOIN ended e ON m.alert_id = e.alert_id AND m.org_id = e.org_id
           WHERE m.org_id IN (SELECT org_id FROM held) AND e.ended_at < ${alertCut.toISOString()}::timestamptz)
       + (SELECT count(*) FROM sar_intake_messages WHERE org_id IN (SELECT org_id FROM held) AND kind = 'test'
           AND received_at < ${alertCut.toISOString()}::timestamptz)
       + (SELECT count(*) FROM sar_test_alerts WHERE org_id IN (SELECT org_id FROM held) AND requested_at < ${alertCut.toISOString()}::timestamptz)
       + (SELECT count(*) FROM sar_alert_view_log WHERE org_id IN (SELECT org_id FROM held) AND viewed_at < ${viewCut.toISOString()}::timestamptz)
       + (SELECT count(*) FROM sar_map_view_log WHERE org_id IN (SELECT org_id FROM held) AND viewed_at < ${viewCut.toISOString()}::timestamptz))::int AS rows`);
    const stale = await tx.execute<{ n: number }>(sql`
      SELECT count(DISTINCT (m.alert_id, m.org_id))::int AS n
      FROM sar_intake_messages m
      WHERE m.kind IN ('overdue', 'send_help') AND m.received_at < ${staleCut.toISOString()}::timestamptz
        AND NOT EXISTS (
          SELECT 1 FROM sar_intake_messages f
          WHERE f.alert_id = m.alert_id AND f.org_id = m.org_id AND f.kind IN ('all_clear', 'disregard'))`);
    return {
      positionsRemoved: positions.length,
      alertMessagesDeleted: messages.length,
      testMessagesDeleted: tests.length,
      testAlertsDeleted: testAlerts.length,
      acksDeleted: acks.length,
      viewLogsDeleted: alertViews.length + mapViews.length,
      staleOpenAlerts: Number([...stale][0]?.n ?? 0),
      heldOrgs: Number([...held][0]?.orgs ?? 0),
      heldRowsSkipped: Number([...held][0]?.rows ?? 0),
    };
  });
  if (summary.staleOpenAlerts > 0) {
    // Kept, not purged (an open alert may still matter), but someone should
    // find out why its all-clear never arrived.
    logger.error({ event: "sar.retention.stale_open_alerts", count: summary.staleOpenAlerts, days: STALE_OPEN_DAYS });
  }
  if (summary.heldRowsSkipped > 0) {
    logger.info({ event: "sar.retention.held_skipped", orgs: summary.heldOrgs, rows: summary.heldRowsSkipped });
  }
  return summary;
}
