"use server";

import { eq } from "drizzle-orm";

import { portalActor } from "@/lib/auth/portal-actor";
import { db } from "@/lib/db";
import {
  orgMemberships,
  sarOrgs,
  sarOrgStatusLog,
  users,
} from "@/lib/db/schema";
import { sendSarOrgPendingReviewEmail, sendSarOrgSubmittedEmail } from "@/lib/email/send";
import { isUniqueViolation } from "@/lib/db/errors";
import { requireVerifiedOrgPhone } from "@/lib/phone/org-phone";
import { ApplicationDocError, checkApplicationDocs, uploadApplicationDocs } from "@/lib/sar/application-docs";
import { assessArea } from "@/lib/sar/area-checks";
import { authorityDocRequired } from "@/lib/sar/authority-doc";
import { setRegionGeom } from "@/lib/sar/geo";
import { recordDeclaration } from "@/lib/sar/declarations";
import { applicationDeclarationSchema, createSarOrgSchema } from "@/lib/sar/schema";
import { SAR_APPROVER_ROLE } from "@/lib/auth/roles";
import { staffEmails } from "@/lib/auth/staff-recipients";
import { logger } from "@/lib/logger";
import { reportError, reportProblem } from "@/lib/report-error";
import { portalUrl } from "@/lib/email/links";

// Server action behind /sar/new (rmdig-ai docs/plans/06 §"SAR org onboarding").
// A signed-in, email-verified user submits an org application: it persists as a
// `pending` sar_orgs row, makes the submitter the org `admin`, logs the
// `submitted` transition, records the applicant's role and declaration, and
// emails the submitter + every SAR approver. The (portal) layout already gates auth/MFA; this action re-checks auth and
// verification because a layout must never be trusted to gate a write
// (docs/plans/06 §Permissions).

export type CreateSarOrgResult =
  | { ok: true; orgId: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

export async function createSarOrgAction(
  _prev: CreateSarOrgResult | null,
  formData: FormData,
): Promise<CreateSarOrgResult> {
  const actor = await portalActor();
  if (!actor.ok) return { ok: false, error: actor.error };
  const userId = actor.userId;

  // Email verification is required before any state-changing action (docs/plans/
  // 06 §Authentication). Read it fresh rather than trusting the session token.
  const [account] = await db
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!account) {
    return { ok: false, error: "Your account could not be found. Sign in again." };
  }
  if (!account.emailVerified) {
    return {
      ok: false,
      error: "Verify your email address before registering an organization.",
    };
  }

  const raw = Object.fromEntries(formData);
  const parsed = createSarOrgSchema.safeParse(raw);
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

  // Both documents are checked now and uploaded only after every other check,
  // so a bad form uploads nothing (AvServ plan 81 D3: proof of authority is
  // required for county and state SAR and for patrols).
  const docsCheck = checkApplicationDocs(formData, { proofDoc: true, authorityDoc: authorityDocRequired(data) });
  if (!docsCheck.ok) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: docsCheck.fieldErrors };
  }

  // An area AvServ would refuse can't be synced once approved, so it's refused
  // here, in the check's own words (plan 33 §6.3 step 3, step 9.6). Before the
  // phone gate and upload, so a refused area costs neither.
  let assessment: Awaited<ReturnType<typeof assessArea>>;
  try {
    assessment = await assessArea(data.region, null);
  } catch (err) {
    logger.error({ event: "sar.create.area_check_failed", userId, err });
    return { ok: false, error: "Couldn't check the service area. Try again in a moment." };
  }
  if (!assessment.ok) {
    logger.info({ event: "sar.create.area_refused", userId, code: assessment.code });
    return { ok: false, error: assessment.message, fieldErrors: { region: [assessment.message] } };
  }

  // Verified-phone gate (no-op when Twilio Verify is unconfigured). Runs
  // before the proof-doc upload so a bad code doesn't orphan a blob.
  const phoneGate = await requireVerifiedOrgPhone(data.contactPhone, data.phoneCode, {
    token: data.phoneProof,
    userId,
  });
  if (!phoneGate.ok) {
    return { ok: false, error: phoneGate.error, fieldErrors: phoneGate.fieldErrors };
  }

  // Upload the documents after field validation (so a bad form doesn't upload)
  // but before the transaction (the row needs the URLs). A failed transaction
  // orphans the blobs — acceptable, and rarer than a failed upload blocking submit.
  let proofDocUrl: string;
  let authorityDocUrl: string | undefined;
  try {
    const uploaded = await uploadApplicationDocs(docsCheck.docs);
    if (!uploaded.proofDocUrl) throw new Error("the required proof document was checked but not uploaded");
    proofDocUrl = uploaded.proofDocUrl;
    authorityDocUrl = uploaded.authorityDocUrl;
  } catch (err) {
    if (err instanceof ApplicationDocError) {
      return { ok: false, error: err.message, fieldErrors: { [err.field]: [err.message] } };
    }
    logger.error({ event: "sar.create.upload_failed", userId, err });
    return { ok: false, error: "Couldn't upload your documents. Try again in a moment." };
  }

  // Persist atomically: the org, its PostGIS region, the submitter's admin
  // membership, and the `submitted` audit entry either all land or none do.
  let orgId: string;
  try {
    orgId = await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(sarOrgs)
        .values({
          orgType: data.orgType,
          name: data.name,
          description: data.description,
          regionName: data.regionName,
          contactName: data.contactName,
          contactEmail: data.contactEmail,
          contactPhone: phoneGate.phone,
          operatingStatus: data.operatingStatus,
          operatingStatusOther: data.operatingStatusOther,
          proofDocUrl,
          authorityDocUrl: authorityDocUrl ?? null,
          createdByUserId: userId,
        })
        .returning({ id: sarOrgs.id });
      if (!org) {
        throw new Error("sar_orgs insert returned no row");
      }
      await setRegionGeom(org.id, data.region, tx);
      await tx.insert(orgMemberships).values({ orgId: org.id, userId, role: "admin" });
      await tx.insert(sarOrgStatusLog).values({
        orgId: org.id,
        action: "submitted",
        fromStatus: null,
        toStatus: "pending",
        actorUserId: userId,
      });
      await recordDeclaration(tx, { orgId: org.id, userId, occasion: "submitted", applicantRole: declared.data.applicantRole });
      return org.id;
    });
  } catch (err) {
    // The only unique index this insert can trip (besides the PK) is the
    // per-phone one, which counts live orgs only (rejected and withdrawn
    // release their number) — surface it as a field error, not a generic failure.
    if (isUniqueViolation(err)) {
      logger.warn({ event: "sar.create.phone_in_use", userId });
      return {
        ok: false,
        error: "Please fix the highlighted fields.",
        fieldErrors: {
          contactPhone: ["This phone number is already used by another organization that is pending or active."],
        },
      };
    }
    logger.error({ event: "sar.create.tx_failed", userId, err });
    return { ok: false, error: "Couldn't submit your application. Try again in a moment." };
  }

  logger.info({ event: "sar.create.success", userId, orgId });

  // Notify outside the transaction: the queue is the source of truth, so an
  // email hiccup must not roll back a submitted org. Failures are logged loudly,
  // never swallowed, but don't fail the submission.
  await notifyOnSubmission(orgId, data.name, account.email);

  return { ok: true, orgId };
}

async function notifyOnSubmission(
  orgId: string,
  orgName: string,
  submitterEmail: string,
): Promise<void> {
  try {
    await sendSarOrgSubmittedEmail(submitterEmail, orgName, portalUrl("/sar/pending"));
  } catch (err) {
    logger.error({ event: "sar.create.submitter_email_failed", orgId, err });
  }
  const reviewUrl = portalUrl(`/admin/sar-approvals#org-${orgId}`);

  // Everyone who can decide SAR orgs: the SAR approvers.
  let staff: string[];
  try {
    staff = await staffEmails([SAR_APPROVER_ROLE]);
  } catch (err) {
    reportError("sar.create.staff_lookup_failed", err, { orgId });
    return;
  }
  if (staff.length === 0) reportProblem("sar.create.no_staff_to_notify", "No rmdig staff to tell about a new SAR application", { orgId });

  for (const email of staff) {
    try {
      await sendSarOrgPendingReviewEmail(email, { orgName, submitterEmail, reviewUrl });
    } catch (err) {
      logger.error({ event: "sar.create.staff_email_failed", orgId, to: email, err });
    }
  }
}
