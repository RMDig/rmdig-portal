import { beforeEach, describe, expect, it, vi } from "vitest";

// Resubmitting a pending SAR application (docs/plans/33): org admins only,
// pending only, area and proof kept unless replaced, a `resubmitted` log row,
// staff emailed; an approved org can never be edited here (CLAUDE.md §0).

const h = vi.hoisted(() => ({
  userId: "admin-1" as string | undefined,
  canManage: true,
  orgRows: [{ status: "pending", hasAuthorityDoc: true, submitterEmail: "sub@sar.org" }] as unknown[],
  admins: [{ email: "op@rmdig.ai" }] as unknown[],
  selectN: 0,
  updates: [] as unknown[],
  updateReturns: [{ id: "org-1" }] as unknown[],
  inserts: [] as unknown[],
  txError: null as unknown,
  upload: vi.fn(),
  setRegion: vi.fn(),
  assess: vi.fn(),
  email: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/db", () => {
  const select = () => {
    const idx = h.selectN++;
    const result = () => Promise.resolve(idx === 0 ? h.orgRows : h.admins);
    const chain: Record<string, unknown> = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      limit: () => result(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => result().then(res, rej),
    };
    return chain;
  };
  const tx = {
    update: () => ({
      set: (v: unknown) => ({
        where: () => ({
          returning: () => {
            h.updates.push(v);
            return Promise.resolve(h.updateReturns);
          },
        }),
      }),
    }),
    insert: () => ({
      values: (v: unknown) => {
        h.inserts.push(v);
        return Promise.resolve();
      },
    }),
  };
  return {
    db: {
      select,
      transaction: async (cb: (t: typeof tx) => unknown) => {
        if (h.txError) throw h.txError;
        return cb(tx);
      },
    },
  };
});
vi.mock("@/lib/auth", () => ({ auth: () => Promise.resolve(h.userId ? { user: { id: h.userId } } : null) }));
vi.mock("@/lib/auth/mfa-gate", () => ({ userMfaGate: () => Promise.resolve({ gate: "ok", roles: [] }) }));
vi.mock("@/lib/auth/org-roles", () => ({ canManageOrg: () => Promise.resolve(h.canManage) }));
vi.mock("@/lib/blob/upload", () => {
  class ProofDocError extends Error {}
  return { ProofDocError, uploadProofDoc: h.upload };
});
vi.mock("@/lib/sar/area-checks", () => ({ assessArea: h.assess }));
vi.mock("@/lib/sar/geo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sar/geo")>()),
  setRegionGeom: h.setRegion,
}));
vi.mock("@/lib/email/send", () => ({ sendSarOrgPendingReviewEmail: h.email }));
vi.mock("@/lib/logger", () => ({ logger: h.log }));

import { updateSarOrgAction } from "@/app/(portal)/sar/[orgId]/edit/actions";
import { APPLICATION_DECLARATION, declarationField, declarationText } from "@/lib/sar/application-declaration";

const ORG = "11111111-1111-4111-8111-111111111111";
const square = { type: "Polygon", coordinates: [[[-108, 37], [-107, 37], [-107, 38], [-108, 37]]] };

function form(extra: Record<string, string | File> = {}): FormData {
  const f = new FormData();
  const fields: Record<string, string | File> = {
    orgType: "ski_patrol",
    name: "Summit Patrol",
    contactName: "Pat",
    contactEmail: "pat@ski.example",
    operatingStatus: "nonprofit",
    region: "",
    proofDoc: new File([], ""),
    applicantRole: "Patrol director",
    declarationVersion: String(APPLICATION_DECLARATION.version),
    ...Object.fromEntries(APPLICATION_DECLARATION.statements.map((_, i) => [declarationField(i), "on"])),
    ...extra,
  };
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.userId = "admin-1";
  h.canManage = true;
  h.orgRows = [{ status: "pending", hasAuthorityDoc: true, submitterEmail: "sub@sar.org" }];
  h.admins = [{ email: "op@rmdig.ai" }];
  h.selectN = 0;
  h.updates = [];
  h.updateReturns = [{ id: ORG }];
  h.inserts = [];
  h.txError = null;
  h.assess.mockResolvedValue({ ok: true, overlaps: [], clip: null });
  h.upload.mockResolvedValue({ url: "https://abc.private.blob.vercel-storage.com/sar-proofs/new.pdf" });
});

describe("updateSarOrgAction", () => {
  it("refuses switching to a ski patrol while keeping a state search & rescue status", async () => {
    const res = await updateSarOrgAction(ORG, null, form({ operatingStatus: "state_sar" }));
    expect(res).toMatchObject({ ok: false, fieldErrors: { operatingStatus: [expect.stringMatching(/ski-area patrol/)] } });
    expect(h.updates).toEqual([]);
  });

  it("saves the edit, keeps area and proof, logs `resubmitted`, clears the note and emails staff", async () => {
    await expect(updateSarOrgAction(ORG, null, form())).resolves.toEqual({ ok: true });
    expect(h.updates[0]).toMatchObject({ orgType: "ski_patrol", name: "Summit Patrol", reviewNote: null });
    expect(h.updates[0]).not.toHaveProperty("proofDocUrl");
    // A reviewer with the old version open can't approve it (CLAUDE.md §0).
    expect(h.updates[0]).toHaveProperty("reviewRevision");
    expect(h.setRegion).not.toHaveBeenCalled();
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.inserts[0]).toMatchObject({ orgId: ORG, action: "resubmitted", fromStatus: "pending", toStatus: "pending", actorUserId: "admin-1" });
    // The resubmitter declares again, in the same transaction.
    expect(h.inserts[1]).toEqual({
      orgId: ORG,
      userId: "admin-1",
      occasion: "resubmitted",
      applicantRole: "Patrol director",
      declarationVersion: APPLICATION_DECLARATION.version,
      declarationText: declarationText(APPLICATION_DECLARATION),
    });
    expect(h.email).toHaveBeenCalledWith("op@rmdig.ai", expect.objectContaining({ orgName: "Summit Patrol", submitterEmail: "sub@sar.org" }));
  });

  it("refuses a resubmit without the role or a ticked box, before any upload", async () => {
    const res = await updateSarOrgAction(ORG, null, form({ applicantRole: " ", [declarationField(0)]: "" }));
    expect(res).toMatchObject({
      ok: false,
      fieldErrors: { applicantRole: expect.any(Array), [declarationField(0)]: ["Tick this box to apply."] },
    });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.updates).toEqual([]);
    expect(h.inserts).toEqual([]);
  });

  it("needs proof of authority when none is on file and the type now requires one, before any upload", async () => {
    h.orgRows = [{ status: "pending", hasAuthorityDoc: false, submitterEmail: "sub@sar.org" }];
    const res = await updateSarOrgAction(ORG, null, form());
    expect(res).toMatchObject({ ok: false, fieldErrors: { authorityDoc: ["Attach your proof-of-authority document."] } });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.updates).toEqual([]);

    // Attached: stored beside the proof of organization, which is kept.
    h.selectN = 0;
    const letter = new File([new Uint8Array([1])], "consent.pdf", { type: "application/pdf" });
    expect(await updateSarOrgAction(ORG, null, form({ authorityDoc: letter }))).toEqual({ ok: true });
    expect(h.updates[0]).toMatchObject({ authorityDocUrl: "https://abc.private.blob.vercel-storage.com/sar-proofs/new.pdf" });
    expect(h.updates[0]).not.toHaveProperty("proofDocUrl");
  });

  it("doesn't need proof of authority for a team type that doesn't require it", async () => {
    h.orgRows = [{ status: "pending", hasAuthorityDoc: false, submitterEmail: "sub@sar.org" }];
    const res = await updateSarOrgAction(ORG, null, form({ orgType: "sar_team", operatingStatus: "volunteer_group" }));
    expect(res).toEqual({ ok: true });
    expect(h.updates[0]).not.toHaveProperty("authorityDocUrl");
  });

  it("replaces the area and the document when provided", async () => {
    const file = new File([new Uint8Array([1])], "new.pdf", { type: "application/pdf" });
    await updateSarOrgAction(ORG, null, form({ region: JSON.stringify(square), proofDoc: file }));
    expect(h.setRegion).toHaveBeenCalledWith(ORG, square, expect.anything());
    expect(h.updates[0]).toMatchObject({ proofDocUrl: "https://abc.private.blob.vercel-storage.com/sar-proofs/new.pdf" });
  });

  it("checks only a new area, and refuses one AvServ would refuse before uploading anything", async () => {
    await updateSarOrgAction(ORG, null, form());
    expect(h.assess).not.toHaveBeenCalled();
    h.assess.mockResolvedValue({ ok: false, code: "area_invalid", message: "Check that its edges don't cross." });
    const file = new File([new Uint8Array([1])], "new.pdf", { type: "application/pdf" });
    h.selectN = 0;
    h.updates = [];
    const res = await updateSarOrgAction(ORG, null, form({ region: JSON.stringify(square), proofDoc: file }));
    expect(res).toEqual({ ok: false, error: "Check that its edges don't cross.", fieldErrors: { region: ["Check that its edges don't cross."] } });
    expect(h.assess).toHaveBeenCalledWith(square, ORG);
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.updates).toEqual([]);
  });

  it("fails loud when the area check itself fails", async () => {
    h.assess.mockRejectedValue(new Error("db down"));
    const res = await updateSarOrgAction(ORG, null, form({ region: JSON.stringify(square) }));
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't check the service area/) });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.resubmit.area_check_failed" }));
    expect(h.updates).toEqual([]);
  });

  it("refuses signed-out users and anyone who isn't the org's admin", async () => {
    h.userId = undefined;
    expect(await updateSarOrgAction(ORG, null, form())).toMatchObject({ ok: false });
    h.userId = "member-1";
    h.canManage = false;
    expect(await updateSarOrgAction(ORG, null, form())).toMatchObject({ ok: false, error: expect.stringMatching(/admins/) });
    expect(h.updates).toEqual([]);
  });

  it("never resubmits a drill team: it isn't an application (plan 37 rule 6)", async () => {
    h.orgRows = [{ status: "pending", isDrill: true, submitterEmail: "admin@rmdig.ai" }];
    expect(await updateSarOrgAction(ORG, null, form())).toEqual({ ok: false, error: "A drill team isn't an application, so it can't be resubmitted." });
    expect(h.updates).toEqual([]);
    expect(h.email).not.toHaveBeenCalled();
  });

  it("never edits an approved org (§0)", async () => {
    h.orgRows = [{ status: "approved", submitterEmail: "sub@sar.org" }];
    expect(await updateSarOrgAction(ORG, null, form())).toMatchObject({ ok: false, error: expect.stringMatching(/under review/) });
    expect(h.updates).toEqual([]);
  });

  it("reports a decision that landed mid-edit instead of overwriting it", async () => {
    h.updateReturns = [];
    expect(await updateSarOrgAction(ORG, null, form())).toMatchObject({ ok: false, error: expect.stringMatching(/decided while you were editing/) });
    expect(h.inserts).toEqual([]);
  });

  it("returns field errors and fails loud on a database error", async () => {
    const bad = await updateSarOrgAction(ORG, null, form({ contactEmail: "nope" }));
    expect(bad).toMatchObject({ ok: false, fieldErrors: { contactEmail: expect.any(Array) } });
    h.selectN = 0;
    h.txError = new Error("connection reset");
    expect(await updateSarOrgAction(ORG, null, form())).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't save/) });
    expect(h.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: "sar.resubmit.tx_failed" }));
  });
});
