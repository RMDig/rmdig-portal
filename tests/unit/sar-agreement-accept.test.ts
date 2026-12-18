import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

// Recording a team's acceptance of the Participation Agreement (AvServ plan 81
// §4): only of exactly the text the signer's page showed, by a team under
// review or taking part, once per text.

const ORG = "11111111-1111-4111-8111-111111111111";
const AGREEMENT = { version: 2, text: "# Agreement\n\nWith «Team name».", assent: "I bind «Team name»." };

const h = vi.hoisted(() => ({
  agreement: null as null | { version: number; text: string; assent: string },
  facts: null as unknown,
  selects: [] as unknown[][],
  inserted: [] as unknown[],
  insertError: null as unknown,
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("@/lib/sar/participation-agreement/index", async () => {
  const { createHash } = await import("node:crypto");
  return {
    currentParticipationAgreement: () => h.agreement,
    scheduleAFacts: () => Promise.resolve(h.facts),
    sha256Hex: (s: string) => createHash("sha256").update(s, "utf8").digest("hex"),
  };
});
vi.mock("@/lib/db", () => {
  const chain = { from: () => chain, where: () => chain, orderBy: () => chain, limit: () => Promise.resolve(h.selects.shift() ?? []) };
  return {
    db: {
      select: () => chain,
      insert: () => ({
        values: (v: unknown) => {
          if (h.insertError) return Promise.reject(h.insertError);
          h.inserted.push(v);
          return Promise.resolve();
        },
      }),
    },
  };
});

import { composeAgreement, scheduleARows, type ScheduleAFacts } from "@/lib/sar/participation-agreement/compose";
import { acceptAgreementSchema, acceptParticipationAgreement } from "@/lib/sar/participation-agreement/accept";

const FACTS: ScheduleAFacts = {
  name: "Summit SAR",
  orgType: "sar_team",
  operatingStatus: "county_sar",
  operatingStatusOther: null,
  contactName: "Ana Rivera",
  contactEmail: "ana@summit.test",
  contactPhone: null,
  acceptanceMode: "open",
  maxActiveCheckouts: null,
  oncallEmail: null,
  oncallEmailVerified: false,
  terms: null,
};
const shownHash = (facts = FACTS) =>
  createHash("sha256").update(composeAgreement(AGREEMENT, facts.name, scheduleARows(facts)).text, "utf8").digest("hex");
const input = (over: Record<string, unknown> = {}) =>
  acceptAgreementSchema.parse({ version: "2", sha256: shownHash(), signerName: " Ana Rivera ", signerTitle: "Team leader", confirm: "on", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  h.agreement = AGREEMENT;
  h.facts = FACTS;
  h.selects = [[{ status: "pending" }], []];
  h.inserted = [];
  h.insertError = null;
});

describe("acceptAgreementSchema", () => {
  it("needs a name, a title and the box, and refuses a bad fingerprint", () => {
    const bad = acceptAgreementSchema.safeParse({ version: "2", sha256: "nope", signerName: " ", signerTitle: "", confirm: "" });
    expect(bad.success).toBe(false);
    expect(Object.keys(bad.error!.flatten().fieldErrors).sort()).toEqual(["confirm", "sha256", "signerName", "signerTitle"]);
    expect(acceptAgreementSchema.safeParse({ ...input(), signerName: "x".repeat(201) }).success).toBe(false);
  });
});

describe("acceptParticipationAgreement", () => {
  it("records the signer, the version, Schedule A as shown and the fingerprint", async () => {
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toEqual({ ok: true, version: 2, already: false });
    expect(h.inserted).toEqual([
      {
        orgId: ORG,
        userId: "u1",
        signerName: "Ana Rivera",
        signerTitle: "Team leader",
        agreementVersion: 2,
        scheduleA: scheduleARows(FACTS),
        textSha256: shownHash(),
      },
    ]);
    expect(h.log.info).toHaveBeenCalledWith({ event: "sar.agreement.accepted", orgId: ORG, userId: "u1", version: 2 });
  });

  it("records nothing new for a second submit of the same text", async () => {
    h.selects = [[{ status: "approved" }], [{ version: 2, sha256: shownHash() }]];
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toEqual({ ok: true, version: 2, already: true });
    expect(h.inserted).toEqual([]);
  });

  it("refuses when the version or the team's details changed after the page was shown", async () => {
    expect(await acceptParticipationAgreement(ORG, "u1", input({ version: "1" }))).toMatchObject({ ok: false, code: "changed" });
    h.selects = [[{ status: "pending" }], []];
    h.facts = { ...FACTS, acceptanceMode: "confirm_first" };
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toMatchObject({ ok: false, code: "changed" });
    expect(h.inserted).toEqual([]);
  });

  it("refuses with nothing published, and for a team that's rejected or withdrawn", async () => {
    h.agreement = null;
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toMatchObject({ ok: false, code: "none_published" });
    h.agreement = AGREEMENT;
    h.selects = [[{ status: "withdrawn" }]];
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toMatchObject({ ok: false, code: "not_accepting" });
    h.selects = [[]];
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toMatchObject({ ok: false, code: "not_accepting" });
    expect(h.inserted).toEqual([]);
  });

  it("fails loud when the write fails", async () => {
    h.insertError = new Error("db down");
    expect(await acceptParticipationAgreement(ORG, "u1", input())).toMatchObject({ ok: false, code: "write_failed" });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.agreement.accept_failed" }));
  });
});
