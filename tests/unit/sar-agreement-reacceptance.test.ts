import { beforeEach, describe, expect, it, vi } from "vitest";

// A new Participation Agreement version: staff are paged daily for every team
// taking part that hasn't accepted it, and nothing else changes (AvServ plan
// 81 §4).

const h = vi.hoisted(() => ({
  current: { version: 2 } as { version: number } | null,
  teams: [] as Array<{ id: string; name: string; status: string }>,
  accepted: new Map<string, number | null>(),
  reportProblem: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  where: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("@/lib/report-error", () => ({ reportProblem: h.reportProblem }));
vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: (w: unknown) => (h.where(w), Promise.resolve(h.teams)) }) }) },
}));
vi.mock("@/lib/sar/participation-agreement/index", () => ({
  currentParticipationAgreement: () => h.current,
  agreementFacts: (ids: string[]) =>
    Promise.resolve(
      new Map(
        ids.map((id) => {
          const v = h.accepted.get(id) ?? null;
          return [id, { currentVersion: h.current?.version ?? null, accepted: v === null ? null : { version: v, acceptedAt: "", signerName: "", signerTitle: "" } }];
        }),
      ),
    ),
}));

import { runAgreementReacceptanceCheck } from "@/lib/sar/participation-agreement/reacceptance";

beforeEach(() => {
  vi.clearAllMocks();
  h.current = { version: 2 };
  h.teams = [
    { id: "a", name: "Summit SAR", status: "approved" },
    { id: "b", name: "Ridge Patrol", status: "suspended" },
    { id: "c", name: "Valley SAR", status: "leaving" },
  ];
  h.accepted = new Map([["a", 2], ["b", 1], ["c", null]]);
});

describe("runAgreementReacceptanceCheck", () => {
  it("pages staff with each team that hasn't accepted the current version", async () => {
    expect(await runAgreementReacceptanceCheck()).toEqual({ currentVersion: 2, teams: 3, notAccepted: 2 });
    expect(h.reportProblem).toHaveBeenCalledWith("sar.agreement.not_reaccepted", "2 SAR teams haven't accepted Participation Agreement version 2", {
      version: 2,
      teams: [
        { orgId: "b", name: "Ridge Patrol", status: "suspended", acceptedVersion: 1 },
        { orgId: "c", name: "Valley SAR", status: "leaving", acceptedVersion: null },
      ],
    });
  });

  it("pages nothing when every team is current, or none is published", async () => {
    h.accepted = new Map([["a", 2], ["b", 2], ["c", 2]]);
    expect(await runAgreementReacceptanceCheck()).toMatchObject({ notAccepted: 0 });
    h.current = null;
    expect(await runAgreementReacceptanceCheck()).toEqual({ currentVersion: null, teams: 0, notAccepted: 0 });
    expect(h.reportProblem).not.toHaveBeenCalled();
  });
});
