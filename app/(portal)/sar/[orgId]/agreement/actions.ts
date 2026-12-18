"use server";

import { revalidatePath } from "next/cache";

import { canManageOrg } from "@/lib/auth/org-roles";
import { portalActor } from "@/lib/auth/portal-actor";
import { requireRecentAuth } from "@/lib/auth/recent-auth";
import { acceptAgreementSchema, acceptParticipationAgreement } from "@/lib/sar/participation-agreement/accept";

// A team's admin accepts the Participation Agreement for the team (AvServ plan
// 81 §4). Admins only, signed in within the last few minutes: the acceptance
// binds the team.

export type AcceptResult =
  | { ok: true }
  | { ok: false; error: string; reauth?: true; fieldErrors?: Record<string, string[] | undefined> };

export async function acceptAgreementAction(orgId: string, _prev: AcceptResult | null, formData: FormData): Promise<AcceptResult> {
  const actor = await portalActor();
  if (!actor.ok) return { ok: false, error: actor.error };
  if (!/^[0-9a-f-]{36}$/i.test(orgId) || !(await canManageOrg(actor.userId, orgId))) {
    return { ok: false, error: "Only your team's admins can accept the Agreement for the team." };
  }
  if (!(await requireRecentAuth(actor.userId)).ok) {
    return { ok: false, reauth: true, error: "For your security, sign in again before accepting." };
  }
  const parsed = acceptAgreementSchema.safeParse({
    version: formData.get("version"),
    sha256: formData.get("sha256"),
    signerName: formData.get("signerName") ?? "",
    signerTitle: formData.get("signerTitle") ?? "",
    confirm: formData.get("confirm") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const r = await acceptParticipationAgreement(orgId, actor.userId, parsed.data);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(`/sar/${orgId}`, "layout");
  return { ok: true };
}
