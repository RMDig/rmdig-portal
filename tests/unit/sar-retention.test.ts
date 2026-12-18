import { beforeEach, describe, expect, it, vi } from "vitest";

// The retention run's bookkeeping (the SQL itself is exercised against a real
// PostGIS: see the PR's test plan). Counts come from RETURNING rows; a stale
// open alert is kept and logged loudly.

const h = vi.hoisted(() => ({ results: [] as unknown[][], sqls: [] as string[], log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("@/lib/db", () => {
  const tx = {
    execute: (q: { queryChunks?: unknown[] }) => {
      h.sqls.push(JSON.stringify(q));
      return Promise.resolve(h.results.shift() ?? []);
    },
  };
  return { db: { transaction: (cb: (t: typeof tx) => unknown) => Promise.resolve(cb(tx)) } };
});

import { runSarRetention } from "@/lib/sar/retention";

beforeEach(() => {
  vi.clearAllMocks();
  h.sqls = [];
});

describe("runSarRetention", () => {
  it("counts what each step removed, in one transaction", async () => {
    // positions, acks, messages, tests, test alerts, alert views, map views, held count, stale count
    h.results = [[1, 1], [1], [1, 1, 1], [1, 1], [1, 1, 1, 1], [1], [1, 1], [{ orgs: 0, rows: 0 }], [{ n: 0 }]];
    expect(await runSarRetention(new Date("2026-10-05T12:00:00Z"))).toEqual({
      positionsRemoved: 2,
      acksDeleted: 1,
      alertMessagesDeleted: 3,
      testMessagesDeleted: 2,
      testAlertsDeleted: 4,
      viewLogsDeleted: 3,
      staleOpenAlerts: 0,
      heldOrgs: 0,
      heldRowsSkipped: 0,
    });
    expect(h.sqls).toHaveLength(9);
    expect(h.log.error).not.toHaveBeenCalled();
  });

  it("binds the cut-offs as ISO timestamps (the driver takes no Date parameters)", async () => {
    h.results = [[], [], [], [], [], [], [], [{ orgs: 0, rows: 0 }], [{ n: 0 }]];
    await runSarRetention(new Date("2026-10-05T12:00:00Z"));
    const all = h.sqls.join("\n");
    expect(all).toContain("2026-10-04T12:00:00.000Z"); // 24 h
    expect(all).toContain("2026-07-07T12:00:00.000Z"); // 90 days
    expect(all).toContain("2025-10-05T12:00:00.000Z"); // 365 days
  });

  it("deletes test messages 90 days after they arrived, since a test never ends", async () => {
    h.results = [[], [], [], [1], [1, 1], [], [], [{ orgs: 0, rows: 0 }], [{ n: 0 }]];
    const r = await runSarRetention(new Date("2026-10-05T12:00:00Z"));
    expect(r.testMessagesDeleted).toBe(1);
    expect(h.sqls[3]).toMatch(/kind = 'test' AND received_at </);
    expect(h.sqls[3]).toContain("2026-07-07T12:00:00.000Z");
    // And the test alert records, on the same clock from when staff sent them.
    expect(r.testAlertsDeleted).toBe(2);
    expect(h.sqls[4]).toMatch(/DELETE FROM sar_test_alerts WHERE requested_at </);
    expect(h.sqls[4]).toContain("2026-07-07T12:00:00.000Z");
  });

  it("keeps an alert that never ended, but logs it loudly after 30 days", async () => {
    h.results = [[], [], [], [], [], [], [], [{ orgs: 0, rows: 0 }], [{ n: 2 }]];
    expect((await runSarRetention(new Date())).staleOpenAlerts).toBe(2);
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.retention.stale_open_alerts", count: 2 }));
  });

  it("deletes nothing of an org under a retention hold, and says what the hold kept", async () => {
    h.results = [[], [], [], [], [], [], [], [{ orgs: 1, rows: 5 }], [{ n: 0 }]];
    const r = await runSarRetention(new Date("2026-10-05T12:00:00Z"));
    expect(r).toMatchObject({ heldOrgs: 1, heldRowsSkipped: 5 });
    // Every delete leaves the held orgs out.
    for (const q of h.sqls.slice(0, 7)) expect(q).toContain("sar_legal_holds WHERE kind = 'retention' AND released_at IS NULL");
    expect(h.log.info).toHaveBeenCalledWith({ event: "sar.retention.held_skipped", orgs: 1, rows: 5 });
  });

  it("logs nothing about holds when none kept anything", async () => {
    h.results = [[], [], [], [], [], [], [], [{ orgs: 1, rows: 0 }], [{ n: 0 }]];
    await runSarRetention(new Date());
    expect(h.log.info).not.toHaveBeenCalled();
  });
});
