import { beforeEach, describe, expect, it, vi } from "vitest";

// Legal-hold actions (AvServ plan 81 D4): rmdig_admin only, validated, both
// kinds set in one transaction, a duplicate open hold refused by name, and a
// release written once.

const ORG = "11111111-1111-4111-8111-111111111111";
const HOLD = "22222222-2222-4222-8222-222222222222";

const h = vi.hoisted(() => ({
  actor: { ok: true, userId: "admin-1" } as { ok: true; userId: string } | { ok: false; error: string },
  isAdmin: true,
  org: [{ name: "Summit SAR", isDrill: false }] as unknown[],
  inserts: [] as unknown[],
  insertError: null as unknown,
  updates: [] as unknown[],
  updateReturns: [{ orgId: "o", kind: "retention" }] as unknown[],
  updateError: null as unknown,
  revalidatePath: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/auth/portal-actor", () => ({ portalActor: () => Promise.resolve(h.actor) }));
vi.mock("@/lib/auth/roles", () => ({ hasPlatformRole: (_id: string, role: string) => Promise.resolve(role === "rmdig_admin" && h.isAdmin) }));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/db", () => {
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(h.org) }) }) }),
    insert: () => ({
      values: (v: unknown) => {
        if (h.insertError) return Promise.reject(h.insertError);
        h.inserts.push(v);
        return Promise.resolve();
      },
    }),
    update: () => ({
      set: (v: unknown) => ({
        where: () => ({
          returning: () => {
            if (h.updateError) return Promise.reject(h.updateError);
            h.updates.push(v);
            return Promise.resolve(h.updateReturns);
          },
        }),
      }),
    }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db };
});

import { releaseLegalHoldAction, setLegalHoldAction } from "@/app/(portal)/admin/sar-legal-holds/actions";

function form(entries: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}
const SET: Array<[string, string]> = [
  ["orgId", ORG],
  ["kinds", "retention"],
  ["kinds", "erasure"],
  ["reason", "Counsel: preservation letter re: matter 2026-14"],
];

beforeEach(() => {
  vi.clearAllMocks();
  h.actor = { ok: true, userId: "admin-1" };
  h.isAdmin = true;
  h.org = [{ name: "Summit SAR", isDrill: false }];
  h.inserts = [];
  h.insertError = null;
  h.updates = [];
  h.updateReturns = [{ orgId: ORG, kind: "retention" }];
  h.updateError = null;
});

describe("setLegalHoldAction", () => {
  it("sets each chosen kind with the reason and who set it", async () => {
    const r = await setLegalHoldAction(null, form(SET));
    expect(r).toEqual({ ok: true, message: expect.stringContaining("Set on Summit SAR") });
    expect(h.inserts).toEqual([
      { orgId: ORG, kind: "retention", reason: "Counsel: preservation letter re: matter 2026-14", setByUserId: "admin-1" },
      { orgId: ORG, kind: "erasure", reason: "Counsel: preservation letter re: matter 2026-14", setByUserId: "admin-1" },
    ]);
    expect(h.revalidatePath).toHaveBeenCalledWith("/admin/sar-legal-holds");
  });

  it("refuses anyone who isn't a platform administrator, writing nothing", async () => {
    h.isAdmin = false;
    expect(await setLegalHoldAction(null, form(SET))).toMatchObject({ ok: false, error: expect.stringMatching(/platform administrator/) });
    h.actor = { ok: false, error: "Sign in." };
    expect(await setLegalHoldAction(null, form(SET))).toMatchObject({ ok: false });
    expect(h.inserts).toEqual([]);
  });

  it("asks for a kind and a reason, and refuses a drill team or an unknown org", async () => {
    const r = await setLegalHoldAction(null, form([["orgId", ORG], ["reason", "  "]]));
    expect(r).toMatchObject({ ok: false, fieldErrors: { kinds: [expect.any(String)], reason: [expect.any(String)] } });
    h.org = [{ name: "Drill", isDrill: true }];
    expect(await setLegalHoldAction(null, form(SET))).toMatchObject({ ok: false, fieldErrors: { orgId: ["Choose an organization."] } });
    h.org = [];
    expect(await setLegalHoldAction(null, form(SET))).toMatchObject({ ok: false, fieldErrors: { orgId: ["Choose an organization."] } });
    expect(h.inserts).toEqual([]);
  });

  it("says so when that kind is already open, and fails loud on any other error", async () => {
    h.insertError = Object.assign(new Error("dup"), { code: "23505" });
    expect(await setLegalHoldAction(null, form(SET))).toMatchObject({ ok: false, fieldErrors: { kinds: [expect.stringMatching(/already has an open hold/)] } });
    h.insertError = new Error("db down");
    expect(await setLegalHoldAction(null, form(SET))).toEqual({ ok: false, error: "Couldn't set the hold. Try again." });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.legal_hold.set_failed" }));
  });
});

describe("releaseLegalHoldAction", () => {
  const RELEASE: Array<[string, string]> = [["holdId", HOLD], ["releaseReason", "Counsel: matter closed"]];

  it("releases an open hold with the reason and who released it", async () => {
    expect(await releaseLegalHoldAction(null, form(RELEASE))).toMatchObject({ ok: true });
    expect(h.updates).toEqual([{ releasedAt: expect.any(Date), releasedByUserId: "admin-1", releaseReason: "Counsel: matter closed" }]);
    expect(h.log.info).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.legal_hold.released", holdId: HOLD }));
  });

  it("refuses a non-admin, a missing reason, and a hold already released", async () => {
    h.isAdmin = false;
    expect(await releaseLegalHoldAction(null, form(RELEASE))).toMatchObject({ ok: false });
    h.isAdmin = true;
    expect(await releaseLegalHoldAction(null, form([["holdId", HOLD]]))).toMatchObject({ ok: false, fieldErrors: { releaseReason: [expect.any(String)] } });
    expect(h.updates).toEqual([]);
    h.updateReturns = [];
    expect(await releaseLegalHoldAction(null, form(RELEASE))).toMatchObject({ ok: false, error: expect.stringMatching(/already released/) });
  });

  it("fails loud when the write fails", async () => {
    h.updateError = new Error("db down");
    expect(await releaseLegalHoldAction(null, form(RELEASE))).toEqual({ ok: false, error: "Couldn't release the hold. Try again." });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.legal_hold.release_failed" }));
  });
});
