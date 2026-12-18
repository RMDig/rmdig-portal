import { beforeEach, describe, expect, it, vi } from "vitest";

// Legal-hold schemas and the Monday digest (AvServ plan 81 D4).

const h = vi.hoisted(() => ({
  holds: [] as unknown[],
  staff: ["a@rmdig.ai", "b@rmdig.ai"] as string[],
  send: vi.fn(),
  reportProblem: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/db", () => {
  const chain = { from: () => chain, innerJoin: () => chain, leftJoin: () => chain, where: () => chain, orderBy: () => Promise.resolve(h.holds) };
  return { db: { select: () => chain } };
});
vi.mock("@/lib/auth/staff-recipients", () => ({ staffEmails: () => Promise.resolve(h.staff) }));
vi.mock("@/lib/email/send", () => ({ sendLegalHoldsStaffEmail: h.send }));
vi.mock("@/lib/email/links", () => ({ portalUrl: (p: string) => `https://rmdig.ai${p}` }));
vi.mock("@/lib/report-error", () => ({ reportProblem: h.reportProblem }));
vi.mock("@/lib/logger", () => ({ logger: h.log }));

import { releaseLegalHoldSchema, runLegalHoldDigest, setLegalHoldSchema } from "@/lib/sar/legal-holds";

const ORG = "11111111-1111-4111-8111-111111111111";
const MONDAY = new Date("2026-12-21T16:15:00Z");
const HOLD = {
  id: "h1",
  orgId: ORG,
  orgName: "Summit SAR",
  orgStatus: "withdrawn",
  kind: "erasure",
  reason: "Subpoena 26-114",
  setAt: new Date("2026-12-01T18:00:00Z"),
  setBy: "staff@rmdig.ai",
  releasedAt: null,
  releasedBy: null,
  releaseReason: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  h.holds = [HOLD];
  h.staff = ["a@rmdig.ai", "b@rmdig.ai"];
  h.send.mockResolvedValue(undefined);
});

describe("setLegalHoldSchema / releaseLegalHoldSchema", () => {
  it("takes one or both kinds with a trimmed reason", () => {
    expect(setLegalHoldSchema.parse({ orgId: ORG, kinds: ["retention", "erasure"], reason: "  letter  " })).toEqual({
      orgId: ORG,
      kinds: ["retention", "erasure"],
      reason: "letter",
    });
  });
  it("refuses no kind, an unknown kind, a blank or overlong reason, and a bad id", () => {
    expect(setLegalHoldSchema.safeParse({ orgId: ORG, kinds: [], reason: "x" }).success).toBe(false);
    expect(setLegalHoldSchema.safeParse({ orgId: ORG, kinds: ["forever"], reason: "x" }).success).toBe(false);
    expect(setLegalHoldSchema.safeParse({ orgId: ORG, kinds: ["erasure"], reason: "   " }).success).toBe(false);
    expect(setLegalHoldSchema.safeParse({ orgId: ORG, kinds: ["erasure"], reason: "x".repeat(1001) }).success).toBe(false);
    expect(setLegalHoldSchema.safeParse({ orgId: "nope", kinds: ["erasure"], reason: "x" }).success).toBe(false);
    expect(releaseLegalHoldSchema.safeParse({ holdId: ORG, releaseReason: "" }).success).toBe(false);
    expect(releaseLegalHoldSchema.safeParse({ holdId: "nope", releaseReason: "done" }).success).toBe(false);
  });
});

describe("runLegalHoldDigest", () => {
  it("emails every platform administrator each open hold on Monday", async () => {
    expect(await runLegalHoldDigest(MONDAY)).toEqual({ digestDay: true, holds: 1, sent: 2, failed: 0 });
    expect(h.send).toHaveBeenCalledWith("a@rmdig.ai", {
      holds: [{ orgName: "Summit SAR", kind: expect.stringMatching(/^Erasure hold/), reason: "Subpoena 26-114", setAt: expect.stringContaining("2026"), setBy: "staff@rmdig.ai" }],
      pageUrl: "https://rmdig.ai/admin/sar-legal-holds",
    });
  });

  it("sends nothing on other days, or with no hold open", async () => {
    expect(await runLegalHoldDigest(new Date("2026-12-22T16:15:00Z"))).toEqual({ digestDay: false, holds: 0, sent: 0, failed: 0 });
    h.holds = [];
    expect(await runLegalHoldDigest(MONDAY)).toEqual({ digestDay: true, holds: 0, sent: 0, failed: 0 });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("pages when no administrator can be told, and counts a failed send loudly", async () => {
    h.staff = [];
    expect(await runLegalHoldDigest(MONDAY)).toMatchObject({ holds: 1, sent: 0 });
    expect(h.reportProblem).toHaveBeenCalledWith("sar.legal_holds.no_staff_to_notify", expect.any(String), { holds: 1 });

    h.staff = ["a@rmdig.ai", "b@rmdig.ai"];
    h.send.mockRejectedValueOnce(new Error("resend down"));
    expect(await runLegalHoldDigest(MONDAY)).toMatchObject({ sent: 1, failed: 1 });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.legal_holds.digest_email_failed", to: "a@rmdig.ai" }));
  });
});
