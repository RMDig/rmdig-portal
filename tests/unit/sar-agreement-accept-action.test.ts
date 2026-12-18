import { beforeEach, describe, expect, it, vi } from "vitest";

// The team-side action: admins only, recently signed in, validated, then the
// lib records it (tested in sar-agreement-accept.test.ts).

const ORG = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({
  actor: { ok: true, userId: "u1" } as { ok: true; userId: string } | { ok: false; error: string },
  admin: true,
  recent: true,
  accept: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/auth/portal-actor", () => ({ portalActor: () => Promise.resolve(h.actor) }));
vi.mock("@/lib/auth/org-roles", () => ({ canManageOrg: () => Promise.resolve(h.admin) }));
vi.mock("@/lib/auth/recent-auth", () => ({ requireRecentAuth: () => Promise.resolve(h.recent ? { ok: true } : { ok: false, reauth: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/sar/participation-agreement/accept", async (orig) => ({
  ...(await orig<typeof import("@/lib/sar/participation-agreement/accept")>()),
  acceptParticipationAgreement: h.accept,
}));
vi.mock("@/lib/sar/participation-agreement/index", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));

import { acceptAgreementAction } from "@/app/(portal)/sar/[orgId]/agreement/actions";

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ version: "1", sha256: "a".repeat(64), signerName: "Ana Rivera", signerTitle: "Team leader", confirm: "on", ...over })) f.append(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.actor = { ok: true, userId: "u1" };
  h.admin = true;
  h.recent = true;
  h.accept.mockResolvedValue({ ok: true, version: 1, already: false });
});

describe("acceptAgreementAction", () => {
  it("records the acceptance for an admin who signed in recently", async () => {
    expect(await acceptAgreementAction(ORG, null, form())).toEqual({ ok: true });
    expect(h.accept).toHaveBeenCalledWith(ORG, "u1", { version: 1, sha256: "a".repeat(64), signerName: "Ana Rivera", signerTitle: "Team leader", confirm: "on" });
    expect(h.revalidatePath).toHaveBeenCalledWith(`/sar/${ORG}`, "layout");
  });

  it("refuses anyone who isn't the team's admin, and asks for a fresh sign-in", async () => {
    h.admin = false;
    expect(await acceptAgreementAction(ORG, null, form())).toMatchObject({ ok: false, error: expect.stringMatching(/admins/) });
    h.admin = true;
    h.recent = false;
    expect(await acceptAgreementAction(ORG, null, form())).toMatchObject({ ok: false, reauth: true });
    h.actor = { ok: false, error: "Sign in." };
    expect(await acceptAgreementAction(ORG, null, form())).toEqual({ ok: false, error: "Sign in." });
    expect(await acceptAgreementAction("not-an-id", null, form())).toMatchObject({ ok: false });
    expect(h.accept).not.toHaveBeenCalled();
  });

  it("asks for the missing fields, and passes on the lib's refusal", async () => {
    expect(await acceptAgreementAction(ORG, null, form({ signerTitle: "", confirm: "" }))).toMatchObject({
      ok: false,
      fieldErrors: { signerTitle: [expect.any(String)], confirm: [expect.any(String)] },
    });
    h.accept.mockResolvedValue({ ok: false, code: "changed", error: "The Agreement or your team's details changed." });
    expect(await acceptAgreementAction(ORG, null, form())).toEqual({ ok: false, error: "The Agreement or your team's details changed." });
    expect(h.revalidatePath).not.toHaveBeenCalled();
  });
});
