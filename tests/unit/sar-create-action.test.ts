import { beforeEach, describe, expect, it, vi } from "vitest";

// Controllable rows + a select-call counter so the two db.select() sites (account
// lookup, then admin lookup) resolve to the right data by call order.
const h = vi.hoisted(() => ({
  account: [{ email: "submitter@sar.org", emailVerified: new Date() }] as Array<{
    email: string;
    emailVerified: Date | null;
  }>,
  admins: [{ email: "admin@rmdig.ai" }] as Array<{ email: string }>,
  orgRow: [{ id: "org-1" }] as Array<{ id: string }>,
  selectN: 0,
  inserted: [] as unknown[],
}));

vi.mock("@/lib/db", () => {
  const makeSelectChain = () => {
    const idx = h.selectN++;
    const result = () => Promise.resolve(idx === 0 ? h.account : h.admins);
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      innerJoin: () => chain,
      limit: () => result(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => result().then(res, rej),
    };
    return chain;
  };
  const tx = {
    insert: () => ({
      values: (v: unknown) => ({
        _capture: h.inserted.push(v),
        returning: () => Promise.resolve(h.orgRow),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve(undefined).then(res, rej),
      }),
    }),
  };
  return {
    db: {
      select: () => makeSelectChain(),
      transaction: (cb: (t: typeof tx) => unknown) => Promise.resolve(cb(tx)),
    },
  };
});

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/auth/mfa-gate", () => ({ userMfaGate: () => Promise.resolve({ gate: "ok", roles: [] }) }));
// Keep the real RegionPolygonSchema (the schema validates the region with it);
// only stub the DB-touching write helper.
const assess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sar/area-checks", () => ({ assessArea: assess }));
vi.mock("@/lib/sar/geo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sar/geo")>()),
  setRegionGeom: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/blob/upload", () => {
  class ProofDocError extends Error {}
  return {
    ProofDocError,
    uploadProofDoc: vi.fn(() => Promise.resolve({ url: "https://blob.example/proof.pdf" })),
  };
});
vi.mock("@/lib/email/send", () => ({
  sendSarOrgSubmittedEmail: vi.fn(() => Promise.resolve()),
  sendSarOrgPendingReviewEmail: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { auth } from "@/lib/auth";
import { uploadProofDoc } from "@/lib/blob/upload";
import { sendSarOrgPendingReviewEmail, sendSarOrgSubmittedEmail } from "@/lib/email/send";
import { APPLICATION_DECLARATION, declarationField, declarationText } from "@/lib/sar/application-declaration";
import { setRegionGeom } from "@/lib/sar/geo";

import { createSarOrgAction } from "@/app/(portal)/sar/new/actions";

const authMock = vi.mocked(auth);

function validFormData(): FormData {
  const fd = new FormData();
  fd.set("name", "San Juan County SAR");
  fd.set("contactName", "Jane Doe");
  fd.set("contactEmail", "jane@sar.org");
  fd.set("operatingStatus", "county_sar");
  fd.set(
    "region",
    JSON.stringify({
      type: "Polygon",
      coordinates: [
        [
          [-108, 37],
          [-107, 37],
          [-107, 38],
          [-108, 38],
          [-108, 37],
        ],
      ],
    }),
  );
  fd.set("applicantRole", "Team leader");
  fd.set("declarationVersion", String(APPLICATION_DECLARATION.version));
  APPLICATION_DECLARATION.statements.forEach((_, i) => fd.set(declarationField(i), "on"));
  fd.set("proofDoc", new File([new Uint8Array([1, 2, 3])], "proof.pdf", { type: "application/pdf" }));
  // A county SAR team's proof of authority is required (AvServ plan 81 D3).
  fd.set("authorityDoc", new File([new Uint8Array([4, 5])], "resolution.pdf", { type: "application/pdf" }));
  return fd;
}

const MB = 1024 * 1024;

beforeEach(() => {
  vi.clearAllMocks();
  h.selectN = 0;
  h.account = [{ email: "submitter@sar.org", emailVerified: new Date() }];
  h.admins = [{ email: "admin@rmdig.ai" }];
  h.orgRow = [{ id: "org-1" }];
  h.inserted = [];
  assess.mockResolvedValue({ ok: true, overlaps: [], clip: null });
  // signed-in by default
  authMock.mockResolvedValue({ user: { id: "user-1", email: "submitter@sar.org" } } as never);
});

describe("createSarOrgAction", () => {
  it("rejects an unauthenticated caller", async () => {
    authMock.mockResolvedValue(null as never);
    const res = await createSarOrgAction(null, validFormData());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/signed in/i);
  });

  it("rejects a user whose email isn't verified", async () => {
    h.account = [{ email: "submitter@sar.org", emailVerified: null }];
    const res = await createSarOrgAction(null, validFormData());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/verify your email/i);
  });

  it("returns field errors for an invalid submission", async () => {
    const fd = validFormData();
    fd.set("contactEmail", "not-an-email");
    const res = await createSarOrgAction(null, fd);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.contactEmail).toBeDefined();
  });

  it("surfaces a bad proof doc as a field error", async () => {
    const fd = validFormData();
    fd.delete("proofDoc"); // no file attached
    const res = await createSarOrgAction(null, fd);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.proofDoc).toBeDefined();
    expect(uploadProofDoc).not.toHaveBeenCalled();
  });

  it("refuses a county or state SAR team, or a patrol, without proof of authority, before any upload", async () => {
    for (const [field, value] of [
      ["operatingStatus", "county_sar"],
      ["operatingStatus", "state_sar"],
      ["orgType", "ski_patrol"],
    ] as const) {
      h.selectN = 0; // the harness answers selects by call order
      const fd = validFormData();
      fd.delete("authorityDoc");
      fd.set(field, value);
      if (value === "ski_patrol") {
        fd.set("operatingStatus", "other");
        fd.set("operatingStatusOther", "Paid patrol employed by the ski area");
      }
      const res = await createSarOrgAction(null, fd);
      expect(res).toMatchObject({ ok: false, fieldErrors: { authorityDoc: ["Attach your proof-of-authority document."] } });
    }
    expect(uploadProofDoc).not.toHaveBeenCalled();
    expect(h.inserted).toEqual([]);
  });

  it("lets other teams apply without proof of authority, storing none", async () => {
    const fd = validFormData();
    fd.delete("authorityDoc");
    fd.set("operatingStatus", "volunteer_group");
    expect(await createSarOrgAction(null, fd)).toEqual({ ok: true, orgId: "org-1" });
    expect(uploadProofDoc).toHaveBeenCalledOnce();
    expect(h.inserted[0]).toMatchObject({ authorityDocUrl: null });
  });

  it("refuses two documents that together pass the shared 4 MB, before any upload", async () => {
    const fd = validFormData();
    fd.set("proofDoc", new File([new Uint8Array(2.5 * MB)], "proof.pdf", { type: "application/pdf" }));
    fd.set("authorityDoc", new File([new Uint8Array(2 * MB)], "letter.pdf", { type: "application/pdf" }));
    const res = await createSarOrgAction(null, fd);
    expect(res).toMatchObject({ ok: false, fieldErrors: { authorityDoc: [expect.stringMatching(/add up to 4\.5 MB; together they must be 4 MB or smaller/)] } });
    expect(uploadProofDoc).not.toHaveBeenCalled();
  });

  it("persists the org, writes the region, and notifies on success", async () => {
    const res = await createSarOrgAction(null, validFormData());
    expect(res).toEqual({ ok: true, orgId: "org-1" });
    // Proof of organization, then proof of authority.
    expect(uploadProofDoc).toHaveBeenCalledTimes(2);
    expect(h.inserted[0]).toMatchObject({ proofDocUrl: "https://blob.example/proof.pdf", authorityDocUrl: "https://blob.example/proof.pdf" });
    expect(setRegionGeom).toHaveBeenCalledOnce();
    expect(setRegionGeom).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ type: "Polygon" }),
      expect.anything(),
    );
    expect(sendSarOrgSubmittedEmail).toHaveBeenCalledWith("submitter@sar.org", "San Juan County SAR", expect.stringMatching(/\/sar\/pending$/));
    expect(sendSarOrgPendingReviewEmail).toHaveBeenCalledWith(
      "admin@rmdig.ai",
      expect.objectContaining({ orgName: "San Juan County SAR" }),
    );
  });

  it("records the applicant's role and the declaration as shown, with the org", async () => {
    const fd = validFormData();
    fd.set("applicantRole", "  Board president ");
    expect(await createSarOrgAction(null, fd)).toEqual({ ok: true, orgId: "org-1" });
    // org, membership, status log, declaration: one transaction.
    expect(h.inserted[3]).toEqual({
      orgId: "org-1",
      userId: "user-1",
      occasion: "submitted",
      applicantRole: "Board president",
      declarationVersion: APPLICATION_DECLARATION.version,
      declarationText: declarationText(APPLICATION_DECLARATION),
    });
  });

  it("refuses an application without a role or a ticked box, with every error at once, before any upload", async () => {
    const fd = validFormData();
    fd.delete("applicantRole");
    fd.delete(declarationField(0));
    fd.set("name", "");
    const res = await createSarOrgAction(null, fd);
    expect(res).toMatchObject({
      ok: false,
      fieldErrors: { name: expect.any(Array), applicantRole: expect.any(Array), [declarationField(0)]: ["Tick this box to apply."] },
    });
    expect(uploadProofDoc).not.toHaveBeenCalled();
    expect(h.inserted).toEqual([]);
  });

  it("refuses a declaration from a page showing another version", async () => {
    const fd = validFormData();
    fd.set("declarationVersion", String(APPLICATION_DECLARATION.version + 1));
    const res = await createSarOrgAction(null, fd);
    expect(res).toMatchObject({ ok: false, fieldErrors: { [declarationField(0)]: [expect.stringMatching(/changed since you opened/)] } });
    expect(h.inserted).toEqual([]);
  });

  it("still succeeds when a notification email fails", async () => {
    vi.mocked(sendSarOrgSubmittedEmail).mockRejectedValueOnce(new Error("resend down"));
    const res = await createSarOrgAction(null, validFormData());
    expect(res.ok).toBe(true);
  });

  it("refuses an area AvServ would refuse, before the upload, in the check's own words", async () => {
    assess.mockResolvedValue({ ok: false, code: "area_too_large", message: "Remove about 17% of its points." });
    const res = await createSarOrgAction(null, validFormData());
    expect(res).toEqual({ ok: false, error: "Remove about 17% of its points.", fieldErrors: { region: ["Remove about 17% of its points."] } });
    expect(assess).toHaveBeenCalledWith(expect.objectContaining({ type: "Polygon" }), null);
    expect(uploadProofDoc).not.toHaveBeenCalled();
    expect(setRegionGeom).not.toHaveBeenCalled();
  });

  it("fails loud when the area check itself fails", async () => {
    assess.mockRejectedValue(new Error("db down"));
    const res = await createSarOrgAction(null, validFormData());
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't check the service area/) });
    expect(uploadProofDoc).not.toHaveBeenCalled();
  });

  it("stores the org type, defaulting to a search & rescue team", async () => {
    await createSarOrgAction(null, validFormData());
    expect(h.inserted[0]).toMatchObject({ orgType: "sar_team" });
    h.selectN = 0;
    h.inserted = [];
    const fd = validFormData();
    fd.set("orgType", "ski_patrol");
    fd.set("operatingStatus", "other");
    fd.set("operatingStatusOther", "Paid patrol employed by the ski area");
    await createSarOrgAction(null, fd);
    expect(h.inserted[0]).toMatchObject({ orgType: "ski_patrol", operatingStatus: "other" });
  });

  it("refuses a ski patrol that claims to be county search & rescue, before any upload", async () => {
    const fd = validFormData();
    fd.set("orgType", "ski_patrol");
    fd.set("operatingStatus", "county_sar");
    const res = await createSarOrgAction(null, fd);
    expect(res).toMatchObject({ ok: false, fieldErrors: { operatingStatus: [expect.stringMatching(/ski-area patrol/)] } });
    expect(uploadProofDoc).not.toHaveBeenCalled();
    expect(h.inserted).toEqual([]);
  });
});
