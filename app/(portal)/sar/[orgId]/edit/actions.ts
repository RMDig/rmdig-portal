"use server";

import { and, eq, sql } from "drizzle-orm";

import { portalActor } from "@/lib/auth/portal-actor";
import { canManageOrg } from "@/lib/auth/org-roles";
import { db } from "@/lib/db";
import { sarOrgs, sarOrgStatusLog, users } from "@/lib/db/schema";
import { sendSarOrgPendingReviewEmail } from "@/lib/email/send";
import { SAR_APPROVER_ROLE } from "@/lib/auth/roles";
import { staffEmails } from "@/lib/auth/staff-recipients";
import { logger } from "@/lib/logger";
import { reportError, reportProblem } from "@/lib/report-error";
import { ApplicationDocError, checkApplicationDocs, uploadApplicationDocs } from "@/lib/sar/application-docs";
import { assessArea } from "@/lib/sar/area-checks";
import { authorityDocRequired } from "@/lib/sar/authority-doc";
import { setRegionGeom } from "@/lib/sar/geo";
import { recordDeclaration } from "@/lib/sar/declarations";
import { applicationDeclarationSchema, updateSarOrgSchema } from "@/lib/sar/schema";
import { portalUrl } from "@/lib/email/links";

// Resubmitting a pending application (docs/plans/33 §4, portal 2). Only the
// org's admins, only while it's pending. An approved team changes its own
// service area on its area page (../area; plan 33 D3, CLAUDE.md §0); its
// other details change through support. The edit, a `resubmitted` log row,
// the declaration and clearing the review note land together; staff
// are emailed afterwards (a failed email is logged, not rolled back).

export type UpdateSarOrgResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

export async function updateSarOrgAction(
  orgId: string,
  _prev: UpdateSarOrgResult | null,
  formData: FormData,
): Promise<UpdateSarOrgResult> {
  const actor = await portalActor();
  if (!actor.ok) return { ok: false, error: actor.error };
  const userId = actor.userId;
  if (!(await canManageOrg(userId, orgId))) {
    return { ok: false, error: "Only your organization's admins can edit the application." };
  }

  const [org] = await db
    .select({
      status: sarOrgs.status,
      isDrill: sarOrgs.isDrill,
      hasAuthorityDoc: sql<boolean>`${sarOrgs.authorityDocUrl} IS NOT NULL`,
      submitterEmail: users.email,
    })
    .from(sarOrgs)
    .innerJoin(users, eq(users.id, sarOrgs.createdByUserId))
    .where(eq(sarOrgs.id, orgId))
    .limit(1);
  if (!org) return { ok: false, error: "That organization no longer exists." };
  // A drill team isn't an application: it's never reviewed, so it's never
  // resubmitted (plan 37 rule 6). Its area changes on its Service area tab.
  if (org.isDrill) {
    logger.warn({ event: "sar.resubmit.drill_refused", userId, orgId });
    return { ok: false, error: "A drill team isn't an application, so it can't be resubmitted." };
  }
  if (org.status !== "pending") {
    return {
      ok: false,
      error: "Only an application under review can be edited. An approved team changes its service area on its Service area tab; for anything else, contact support.",
    };
  }

  // The applicant declares again for what they resubmit (AvServ plan 81,
  // Application Part 2), and may be a different admin from the first time.
  const raw = Object.fromEntries(formData);
  const parsed = updateSarOrgSchema.safeParse(raw);
  const declared = applicationDeclarationSchema.safeParse(raw);
  if (!parsed.success || !declared.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: {
        ...(parsed.success ? {} : parsed.error.flatten().fieldErrors),
        ...(declared.success ? {} : declared.error.flatten().fieldErrors),
      },
    };
  }
  const data = parsed.data;

  // Both documents are optional here ("keep the one on file"), except proof of
  // authority when the type or status now needs one and none is on file
  // (AvServ plan 81 D3). Checked before any upload.
  const docsCheck = checkApplicationDocs(formData, {
    proofDoc: false,
    authorityDoc: !org.hasAuthorityDoc && authorityDocRequired(data),
  });
  if (!docsCheck.ok) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: docsCheck.fieldErrors };
  }

  // A new area AvServ would refuse can't be synced once approved (plan 33 §6.3
  // step 3, step 9.6). Before the upload, so a refused area doesn't orphan one.
  if (data.region) {
    let assessment: Awaited<ReturnType<typeof assessArea>>;
    try {
      assessment = await assessArea(data.region, orgId);
    } catch (err) {
      logger.error({ event: "sar.resubmit.area_check_failed", userId, orgId, err });
      return { ok: false, error: "Couldn't check the service area. Try again in a moment." };
    }
    if (!assessment.ok) {
      logger.info({ event: "sar.resubmit.area_refused", userId, orgId, code: assessment.code });
      return { ok: false, error: assessment.message, fieldErrors: { region: [assessment.message] } };
    }
  }

  // A new document is optional; an empty file input means "keep it".
  let uploaded: Awaited<ReturnType<typeof uploadApplicationDocs>>;
  try {
    uploaded = await uploadApplicationDocs(docsCheck.docs);
  } catch (err) {
    if (err instanceof ApplicationDocError) {
      return { ok: false, error: err.message, fieldErrors: { [err.field]: [err.message] } };
    }
    logger.error({ event: "sar.resubmit.upload_failed", userId, orgId, err });
    return { ok: false, error: "Couldn't upload your documents. Try again in a moment." };
  }
  const { proofDocUrl, authorityDocUrl } = uploaded;

  try {
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(sarOrgs)
        .set({
          orgType: data.orgType,
          name: data.name,
          description: data.description ?? null,
          regionName: data.regionName ?? null,
          contactName: data.contactName,
          contactEmail: data.contactEmail,
          operatingStatus: data.operatingStatus,
          operatingStatusOther: data.operatingStatusOther ?? null,
          reviewNote: null,
          ...(proofDocUrl ? { proofDocUrl } : {}),
          ...(authorityDocUrl ? { authorityDocUrl } : {}),
          // A reviewer with the old version open can't decide on it any more.
          reviewRevision: sql`${sarOrgs.reviewRevision} + 1`,
        })
        // Re-checked inside the write so a concurrent approval can't be overwritten.
        .where(and(eq(sarOrgs.id, orgId), eq(sarOrgs.status, "pending")))
        .returning({ id: sarOrgs.id });
      if (updated.length === 0) throw new StatusChanged();
      if (data.region) await setRegionGeom(orgId, data.region, tx);
      await tx.insert(sarOrgStatusLog).values({
        orgId,
        action: "resubmitted",
        fromStatus: "pending",
        toStatus: "pending",
        actorUserId: userId,
      });
      await recordDeclaration(tx, { orgId, userId, occasion: "resubmitted", applicantRole: declared.data.applicantRole });
    });
  } catch (err) {
    if (err instanceof StatusChanged) {
      return { ok: false, error: "This application was decided while you were editing. Reload to see its status." };
    }
    logger.error({ event: "sar.resubmit.tx_failed", userId, orgId, err });
    return { ok: false, error: "Couldn't save your changes. Try again in a moment." };
  }

  logger.info({ event: "sar.resubmit.success", userId, orgId, newRegion: !!data.region, newProof: !!proofDocUrl, newAuthority: !!authorityDocUrl });
  await notifyStaff(orgId, data.name, org.submitterEmail);
  return { ok: true };
}

class StatusChanged extends Error {}

async function notifyStaff(orgId: string, orgName: string, submitterEmail: string): Promise<void> {
  const reviewUrl = portalUrl(`/admin/sar-approvals#org-${orgId}`);
  // Everyone who can decide SAR orgs: the SAR approvers.
  let staff: string[];
  try {
    staff = await staffEmails([SAR_APPROVER_ROLE]);
  } catch (err) {
    reportError("sar.resubmit.staff_lookup_failed", err, { orgId });
    return;
  }
  if (staff.length === 0) reportProblem("sar.resubmit.no_staff_to_notify", "No rmdig staff to tell about a resubmitted SAR application", { orgId });
  for (const email of staff) {
    try {
      await sendSarOrgPendingReviewEmail(email, { orgName, submitterEmail, reviewUrl });
    } catch (err) {
      logger.error({ event: "sar.resubmit.staff_email_failed", orgId, to: email, err });
    }
  }
}
