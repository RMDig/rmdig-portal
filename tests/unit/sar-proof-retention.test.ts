import { beforeEach, describe, expect, it, vi } from "vitest";

// Proof-document retention (AvServ plan 81 P5): when each org's files are
// due, and the run's bookkeeping around Blob deletes, holds and failures.
// The SQL itself runs against a real schema in
// tests/integration/sar-proof-retention.test.ts.

const h = vi.hoisted(() => ({
  results: [] as unknown[][],
  sqls: [] as string[],
  inserted: [] as unknown[],
  updated: [] as unknown[],
  txFails: false,
  del: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  reportError: vi.fn(),
  reportProblem: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("@/lib/report-error", () => ({ reportError: h.reportError, reportProblem: h.reportProblem }));
vi.mock("@/lib/blob/upload", () => ({ deleteProofDoc: h.del }));
vi.mock("@/lib/db", () => {
  const execute = (q: unknown) => {
    h.sqls.push(JSON.stringify(q));
    return Promise.resolve(h.results.shift() ?? []);
  };
  const update = () => ({ set: (v: unknown) => ({ where: () => (h.updated.push(v), Promise.resolve()) }) });
  const tx = { execute, update, insert: () => ({ values: (v: unknown) => (h.inserted.push(v), Promise.resolve()) }) };
  return {
    db: {
      execute,
      update,
      transaction: (cb: (t: typeof tx) => unknown) => (h.txFails ? Promise.reject(new Error("tx down")) : Promise.resolve(cb(tx))),
    },
  };
});

import { proofRetentionDecision, runProofRetention, runReplacedProofDeletion, type ProofRetentionRow } from "@/lib/sar/proof-retention";

const NOW = new Date("2027-03-01T12:00:00Z");
const row = (over: Partial<ProofRetentionRow> = {}): ProofRetentionRow => ({
  id: "11111111-1111-4111-8111-111111111111",
  status: "rejected",
  proofDocUrl: "https://blob/p",
  authorityDocUrl: null,
  clockStartedAt: new Date("2026-02-28T09:00:00Z"),
  failingSince: null,
  held: false,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.results = [];
  h.sqls = [];
  h.inserted = [];
  h.updated = [];
  h.txFails = false;
  h.del.mockResolvedValue(undefined);
});

describe("proofRetentionDecision", () => {
  it("keeps a rejected org's proof 1 calendar year, and a withdrawn one's 3", () => {
    const rejected = row({ clockStartedAt: new Date("2026-03-01T12:00:01Z") });
    expect(proofRetentionDecision(rejected, NOW)).toEqual({ action: "wait" });
    expect(proofRetentionDecision(rejected, new Date("2027-03-01T12:00:01Z"))).toMatchObject({ action: "delete", reason: "rejected" });

    const withdrawn = row({ status: "withdrawn", clockStartedAt: new Date("2024-03-01T12:00:00Z") });
    expect(proofRetentionDecision(withdrawn, new Date("2027-03-01T11:59:59Z"))).toEqual({ action: "wait" });
    expect(proofRetentionDecision(withdrawn, NOW)).toMatchObject({ action: "delete", reason: "agreement_ended" });
  });

  it("holds a due org under a retention hold, and can't place one with no clock", () => {
    expect(proofRetentionDecision(row({ held: true }), NOW)).toMatchObject({ action: "held", reason: "rejected" });
    expect(proofRetentionDecision(row({ held: true, clockStartedAt: new Date("2027-01-01T00:00:00Z") }), NOW)).toEqual({ action: "wait" });
    expect(proofRetentionDecision(row({ clockStartedAt: null }), NOW)).toEqual({ action: "no_clock" });
  });
});

// The read's row as the driver returns it (timestamps as strings).
const raw = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  status: "rejected",
  proofDocUrl: "https://blob/p",
  authorityDocUrl: "https://blob/a",
  failingSince: null,
  clockStartedAt: "2026-01-01T00:00:00Z",
  held: false,
  ...over,
});

describe("runProofRetention", () => {
  it("deletes both files, then clears the org and records each file", async () => {
    h.results = [[raw()], [{ held: false }], []];
    expect(await runProofRetention(NOW)).toEqual({ due: 1, orgsDeleted: 1, filesDeleted: 2, heldSkipped: 0, failed: 0, paged: 0, noClock: 0 });
    expect(h.del.mock.calls).toEqual([["https://blob/p"], ["https://blob/a"]]);
    expect(h.sqls[2]).toContain("proof_deleted_at");
    expect(h.sqls[2]).toContain(NOW.toISOString());
    expect(h.inserted).toEqual([
      [
        expect.objectContaining({ file: "organization", reason: "rejected", deletedAt: NOW, clockStartedAt: new Date("2026-01-01T00:00:00Z") }),
        expect.objectContaining({ file: "authority", reason: "rejected" }),
      ],
    ]);
  });

  it("leaves an org that isn't due, and pages for one with no clock", async () => {
    h.results = [[raw({ clockStartedAt: "2027-02-01T00:00:00Z" }), raw({ id: "x", clockStartedAt: null })]];
    expect(await runProofRetention(NOW)).toMatchObject({ due: 0, noClock: 1, orgsDeleted: 0 });
    expect(h.del).not.toHaveBeenCalled();
    expect(h.reportProblem).toHaveBeenCalledWith("sar.proof_retention.no_clock", expect.any(String), expect.objectContaining({ orgId: "x" }));
  });

  it("skips an org under a retention hold, including one set since the read", async () => {
    h.results = [[raw({ held: true }), raw({ id: "y" })], [{ held: true }]];
    expect(await runProofRetention(NOW)).toMatchObject({ due: 2, heldSkipped: 2, orgsDeleted: 0 });
    expect(h.del).not.toHaveBeenCalled();
    expect(h.log.info).toHaveBeenCalledWith({ event: "sar.proof_retention.held_skipped", count: 2 });
  });

  it("counts a failed delete and logs it, then pages once it has failed for 3 days", async () => {
    h.del.mockRejectedValue(new Error("blob down"));
    h.results = [[raw({ failingSince: "2027-02-27T12:00:01Z" })], [{ held: false }], []];
    expect(await runProofRetention(NOW)).toMatchObject({ due: 1, failed: 1, paged: 0, orgsDeleted: 0 });
    expect(h.sqls[2]).toContain("proof_delete_failures + 1");
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.proof_retention.delete_failed" }));
    expect(h.reportError).not.toHaveBeenCalled();
    expect(h.inserted).toEqual([]);

    h.results = [[raw({ failingSince: "2027-02-26T12:00:00Z" })], [{ held: false }], []];
    expect(await runProofRetention(NOW)).toMatchObject({ failed: 1, paged: 1 });
    expect(h.reportError).toHaveBeenCalledWith("sar.proof_retention.delete_failing", expect.any(Error), expect.objectContaining({ days: 3 }));
  });

  it("pages when the files went but the record couldn't be written", async () => {
    h.txFails = true;
    h.results = [[raw()], [{ held: false }]];
    expect(await runProofRetention(NOW)).toMatchObject({ failed: 1, paged: 1 });
    expect(h.reportError).toHaveBeenCalledWith("sar.proof_retention.record_failed", expect.any(Error), expect.any(Object));
  });
});

// A replaced file's row as the driver returns it.
const replacedRow = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  orgId: "11111111-1111-4111-8111-111111111111",
  file: "organization",
  url: "https://blob/old",
  replacedAt: "2027-02-20T00:00:00Z",
  failingSince: null,
  held: false,
  ...over,
});

describe("runReplacedProofDeletion", () => {
  it("deletes the file, stamps the row and records it as replaced", async () => {
    h.results = [[replacedRow()], [{ held: false }]];
    expect(await runReplacedProofDeletion(NOW)).toEqual({ pending: 1, deleted: 1, heldSkipped: 0, failed: 0, paged: 0 });
    expect(h.del.mock.calls).toEqual([["https://blob/old"]]);
    expect(h.updated).toEqual([{ deletedAt: NOW, deleteFailingSince: null }]);
    expect(h.inserted).toEqual([
      expect.objectContaining({ file: "organization", reason: "replaced", clockStartedAt: new Date("2027-02-20T00:00:00Z"), deletedAt: NOW }),
    ]);
  });

  it("keeps a file whose org is held, including a hold set since the read", async () => {
    h.results = [[replacedRow({ held: true }), replacedRow({ id: "r2" })], [{ held: true }]];
    expect(await runReplacedProofDeletion(NOW)).toMatchObject({ pending: 2, deleted: 0, heldSkipped: 2 });
    expect(h.del).not.toHaveBeenCalled();
  });

  it("counts a failed delete on the row and logs it, then pages once it has failed for 3 days", async () => {
    h.del.mockRejectedValue(new Error("blob down"));
    h.results = [[replacedRow()], [{ held: false }]];
    expect(await runReplacedProofDeletion(NOW)).toMatchObject({ failed: 1, paged: 0, deleted: 0 });
    expect(h.updated).toEqual([expect.objectContaining({ deleteFailingSince: NOW })]);
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.proof_retention.replaced_delete_failed", replacedId: "r1" }));
    expect(h.reportError).not.toHaveBeenCalled();
    expect(h.inserted).toEqual([]);

    h.results = [[replacedRow({ failingSince: "2027-02-26T12:00:00Z" })], [{ held: false }]];
    expect(await runReplacedProofDeletion(NOW)).toMatchObject({ failed: 1, paged: 1 });
    expect(h.reportError).toHaveBeenCalledWith("sar.proof_retention.replaced_delete_failing", expect.any(Error), expect.objectContaining({ days: 3 }));
  });

  it("retries when the file went but its record couldn't be written", async () => {
    h.txFails = true;
    h.results = [[replacedRow()], [{ held: false }]];
    expect(await runReplacedProofDeletion(NOW)).toMatchObject({ failed: 1, deleted: 0 });
    expect(h.updated).toEqual([expect.objectContaining({ deleteFailingSince: NOW })]);
  });
});
