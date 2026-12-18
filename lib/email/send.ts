import { render } from "@react-email/components";
import * as Sentry from "@sentry/nextjs";
import { Resend } from "resend";

import { RESET_TOKEN_TTL_MINUTES } from "../auth/reset-tokens";
import { env } from "../env";
import { logger } from "../logger";
import { shouldDeliverEmail } from "../preview-guard";
import { INVITE_TOKEN_TTL_DAYS } from "../sar/invitations";
import AdCreativeDecisionEmail, {
  type AdCreativeDecision,
} from "./templates/AdCreativeDecisionEmail";
import AdCreativePendingReviewEmail from "./templates/AdCreativePendingReviewEmail";
import AdvertiserInviteEmail from "./templates/AdvertiserInviteEmail";
import CollectionSignupEmail, {
  type CollectionSignupEmailProps,
} from "./templates/CollectionSignupEmail";
import DataDeletionAdminEmail from "./templates/DataDeletionAdminEmail";
import DataDeletionConfirmEmail from "./templates/DataDeletionConfirmEmail";
import CronWatchStaffEmail, { type CronWatchStaffEmailProps } from "./templates/CronWatchStaffEmail";
import DeletionClockEmail, { type DeletionClockEmailProps } from "./templates/DeletionClockEmail";
import OncallEmailConfirmEmail, { type OncallEmailConfirmEmailProps } from "./templates/OncallEmailConfirmEmail";
import DrillLoginEmail from "./templates/DrillLoginEmail";
import DataDeletionReceivedEmail from "./templates/DataDeletionReceivedEmail";
import OrgInviteEmail from "./templates/OrgInviteEmail";
import PatrolReverifyStaffEmail, { type PatrolReverifyStaffEmailProps } from "./templates/PatrolReverifyStaffEmail";
import PatrolReverifyTeamEmail, { type PatrolReverifyTeamEmailProps } from "./templates/PatrolReverifyTeamEmail";
import PlatformInviteEmail from "./templates/PlatformInviteEmail";
import ResetPasswordEmail from "./templates/ResetPasswordEmail";
import RestrictionReviewRequestedEmail from "./templates/RestrictionReviewRequestedEmail";
import RestrictionReviewUpheldEmail from "./templates/RestrictionReviewUpheldEmail";
import SarNoAdminStaffEmail, { type SarNoAdminStaffEmailProps } from "./templates/SarNoAdminStaffEmail";
import LegalHoldsStaffEmail, { type LegalHoldsStaffEmailProps } from "./templates/LegalHoldsStaffEmail";
import SarApprovalWaitingEmail, { type SarApprovalWaitingEmailProps } from "./templates/SarApprovalWaitingEmail";
import SarAreaChangedEmail, { type SarAreaChangedEmailProps } from "./templates/SarAreaChangedEmail";
import SarTeamRecoveryEmail, { type SarTeamRecoveryEmailProps } from "./templates/SarTeamRecoveryEmail";
import SarLeavingStaffEmail, { type SarLeavingStaffEmailProps } from "./templates/SarLeavingStaffEmail";
import SarOrgDecisionEmail, { type SarOrgDecision } from "./templates/SarOrgDecisionEmail";
import SarTeamStatusEmail, { type SarTeamStatusEmailProps } from "./templates/SarTeamStatusEmail";
import SarOrgPendingReviewEmail from "./templates/SarOrgPendingReviewEmail";
import SarAlertNotifyEmail, { type SarAlertNotifyKind } from "./templates/SarAlertNotifyEmail";
import SarOrgSubmittedEmail from "./templates/SarOrgSubmittedEmail";
import SarTermsDecisionEmail, { type SarTermsDecision } from "./templates/SarTermsDecisionEmail";
import SarTermsPendingReviewEmail from "./templates/SarTermsPendingReviewEmail";
import SecurityNoticeEmail, { type SecurityNoticeEmailProps } from "./templates/SecurityNoticeEmail";
import VerifyEmail from "./templates/VerifyEmail";
import type { AdvertiserRole, TeamRole } from "../labels";

// Lazy so importing this module never depends on the key being present —
// RESEND_API_KEY is optional in the env schema (a deploy without it must still
// serve pages). Actually sending without the key fails loud, per house rules.
let resendClient: Resend | null = null;
function getResend(): Resend {
  if (!env.RESEND_API_KEY) {
    throw new Error(
      "RESEND_API_KEY is not set — transactional email is unconfigured in this environment",
    );
  }
  resendClient ??= new Resend(env.RESEND_API_KEY);
  return resendClient;
}

// Every send goes through here. On a Vercel preview an email is logged, not
// sent, unless all its recipients are on PREVIEW_EMAIL_RECIPIENTS: previews
// exercise the flows without mailing anyone by accident, and a listed tester
// can still receive a new template end to end (runbook "Preview deployments").
// The body is never logged; it can carry a sign-in or deletion token.
//
// Any failure (the template, an unconfigured key, Resend refusing or not
// answering) is logged, sent to Sentry and rethrown, here and only here, so
// every email in the portal is loud when it fails without each caller having
// to remember to report it. Callers still decide what the user sees.
async function deliver(m: {
  kind: string;
  label: string;
  to: string;
  subject: string;
  html: Promise<string>;
  log?: Record<string, unknown>;
}): Promise<void> {
  try {
    // Awaited first, on every path, so a template that fails to render is
    // caught here even on a preview that doesn't send.
    const html = await m.html;
    if (!shouldDeliverEmail(env.VERCEL_ENV, env.PREVIEW_EMAIL_RECIPIENTS, m.to)) {
      logger.info({ event: `email.${m.kind}.preview_logged`, to: m.to, subject: m.subject, ...m.log });
      return;
    }

    const { data, error } = await getResend().emails.send({
      from: `rmdig <${env.RESEND_FROM_EMAIL}>`,
      to: m.to,
      subject: m.subject,
      html,
    });
    if (error) throw new Error(`Resend rejected ${m.label} email: ${error.message}`);
    logger.info({ event: `email.${m.kind}.sent`, to: m.to, ...m.log, resendId: data?.id });
  } catch (err) {
    const event = `email.${m.kind}.failed`;
    logger.error({ event, to: m.to, ...m.log, err });
    Sentry.captureException(err, { tags: { event, email_kind: m.kind }, extra: { ...m.log } });
    throw err;
  }
}

const VERIFY_EMAIL_EXPIRES_HOURS = 24;

export async function sendVerificationEmail(to: string, verifyUrl: string): Promise<void> {
  const html = render(
    VerifyEmail({ verifyUrl, expiresInHours: VERIFY_EMAIL_EXPIRES_HOURS }),
  );

  await deliver({
    kind: "verification",
    label: "verification",
    to,
    subject: "Verify your email",
    html,
  });
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  const html = render(
    ResetPasswordEmail({ resetUrl, expiresInMinutes: RESET_TOKEN_TTL_MINUTES }),
  );

  await deliver({
    kind: "password_reset",
    label: "password-reset",
    to,
    subject: "Reset your password",
    html,
  });
}

/** To a new drill login (plan 37 §4.2) or drill user (no team, §4.11): a
 *  set-password link staff created, not a reset anyone asked for. Marked drill
 *  in the subject, as every drill email. */
export async function sendDrillLoginEmail(to: string, params: { teamName: string | null; setPasswordUrl: string }): Promise<void> {
  await deliver({
    kind: "drill_login",
    label: "drill-login",
    to,
    subject: `[DRILL] Set your password: ${params.teamName ?? "drill AvAI user"}`,
    html: render(DrillLoginEmail({ ...params, expiresInMinutes: RESET_TOKEN_TTL_MINUTES })),
  });
}

export async function sendSarOrgSubmittedEmail(to: string, orgName: string, statusUrl: string): Promise<void> {
  const html = render(SarOrgSubmittedEmail({ orgName, statusUrl }));

  await deliver({
    kind: "sar_submitted",
    label: "SAR-submitted",
    to,
    subject: "We received your SAR organization application",
    html,
  });
}

export async function sendSarOrgPendingReviewEmail(
  to: string,
  params: { orgName: string; submitterEmail: string; reviewUrl: string },
): Promise<void> {
  const html = render(SarOrgPendingReviewEmail(params));

  await deliver({
    kind: "sar_pending_review",
    label: "SAR-pending-review",
    to,
    subject: `SAR org awaiting review: ${params.orgName}`,
    html,
  });
}

/** To a team's admins: staff suspended it, or moved it back to review (plan 33 §6.4). */
export async function sendSarTeamStatusEmail(to: string, params: SarTeamStatusEmailProps): Promise<void> {
  await deliver({
    kind: "sar_team_status",
    label: "SAR-team-status",
    to,
    subject: params.change === "suspended" ? `Your team is suspended: ${params.orgName}` : `Your team is back under review: ${params.orgName}`,
    html: render(SarTeamStatusEmail(params)),
  });
}

/** To a team's admins when an AvAI server can't send the team alerts, with
 *  the fix (plan 33 §6.9 F4). Marked drill for a drill team. */
export async function sendSarTeamRecoveryEmail(to: string, params: SarTeamRecoveryEmailProps & { drill?: boolean }): Promise<void> {
  await deliver({
    kind: "sar_team_recovery",
    label: "SAR-team-recovery",
    to,
    subject: `${params.drill ? "[DRILL] " : ""}AvAI can't send your team alerts: ${params.teamName}`,
    html: render(SarTeamRecoveryEmail(params)),
  });
}

/** To a confirm-first team's admins: someone new waits for approval (plan 33
 *  9.8). Marked drill for a drill team. */
export async function sendSarApprovalWaitingEmail(to: string, params: SarApprovalWaitingEmailProps): Promise<void> {
  await deliver({
    kind: "sar_approval_waiting",
    label: "SAR-approval-waiting",
    to,
    subject: `${params.drill ? "[DRILL] " : ""}Someone is waiting for your team's approval: ${params.teamName}`,
    html: render(SarApprovalWaitingEmail(params)),
  });
}

/** To SAR approvers, daily, while a live team has no admin (plan 33 §6.4). */
export async function sendSarNoAdminStaffEmail(to: string, params: SarNoAdminStaffEmailProps): Promise<void> {
  await deliver({
    kind: "sar_no_admin",
    label: "SAR-no-admin",
    to,
    subject: params.teams.length === 1 ? `SAR team with no admin: ${params.teams[0]!.name}` : `${params.teams.length} SAR teams have no admin`,
    html: render(SarNoAdminStaffEmail(params)),
  });
}

/** To rmdig admins each Monday while any legal hold is open (lib/sar/legal-holds.ts). */
export async function sendLegalHoldsStaffEmail(to: string, params: LegalHoldsStaffEmailProps): Promise<void> {
  await deliver({
    kind: "legal_holds",
    label: "legal-holds",
    to,
    subject: params.holds.length === 1 ? `Open legal hold: ${params.holds[0]!.orgName}` : `${params.holds.length} legal holds are open`,
    html: render(LegalHoldsStaffEmail(params)),
  });
}

/** To rmdig admins, daily, while a scheduled job hasn't run (lib/cron/watch.ts). */
export async function sendCronWatchStaffEmail(to: string, params: CronWatchStaffEmailProps): Promise<void> {
  await deliver({
    kind: "cron_watch",
    label: "cron-watch",
    to,
    subject: params.jobs.length === 1 ? `Scheduled job didn't run: ${params.jobs[0]!.path}` : `${params.jobs.length} scheduled jobs didn't run`,
    html: render(CronWatchStaffEmail(params)),
  });
}

/** To a team's proposed on-call address: a link to confirm it (plan 33 9.10). */
export async function sendOncallEmailConfirmEmail(to: string, params: OncallEmailConfirmEmailProps): Promise<void> {
  await deliver({
    kind: "sar_oncall_confirm",
    label: "SAR-oncall-confirm",
    to,
    subject: `${params.drill ? "[DRILL] " : ""}Confirm the on-call email for ${params.teamName}`,
    html: render(OncallEmailConfirmEmail(params)),
  });
}

/** Informational: a team changed its own service area (plan 33 D3). */
export async function sendSarAreaChangedEmail(to: string, params: SarAreaChangedEmailProps & { drill?: boolean }): Promise<void> {
  await deliver({
    kind: "sar_area_changed",
    label: "SAR-area-changed",
    to,
    subject: `SAR team changed its service area: ${params.orgName}${params.drill ? " (drill)" : ""}`,
    html: render(SarAreaChangedEmail(params)),
  });
}

export async function sendSarLeavingStaffEmail(to: string, params: SarLeavingStaffEmailProps & { drill?: boolean }): Promise<void> {
  const what = params.change === "give_notice" ? "gave its leaving notice" : "undid its leaving notice";
  await deliver({
    kind: "sar_leaving_staff",
    label: "SAR-leaving-staff",
    to,
    subject: `SAR team ${what}: ${params.orgName}${params.drill ? " (drill)" : ""}`,
    html: render(SarLeavingStaffEmail(params)),
  });
}

const DECISION_SUBJECT: Record<SarOrgDecision, string> = {
  approved: "Your SAR organization is approved",
  rejected: "An update on your SAR organization application",
  changes_requested: "Your SAR organization application needs changes",
};

export async function sendSarOrgDecisionEmail(
  to: string,
  params: { orgName: string; decision: SarOrgDecision; note?: string; actionUrl?: string },
): Promise<void> {
  const html = render(SarOrgDecisionEmail(params));

  await deliver({
    kind: "sar_decision",
    label: "SAR-decision",
    to,
    subject: DECISION_SUBJECT[params.decision],
    html,
    log: { decision: params.decision },
  });
}

export async function sendOrgInviteEmail(
  to: string,
  params: { orgName: string; inviteUrl: string; role: TeamRole },
): Promise<void> {
  const html = render(
    OrgInviteEmail({ ...params, expiresInDays: INVITE_TOKEN_TTL_DAYS }),
  );

  await deliver({
    kind: "org_invite",
    label: "org-invite",
    to,
    subject: `You're invited to join ${params.orgName} on rmdig`,
    html,
  });
}

export async function sendAdvertiserInviteEmail(
  to: string,
  params: { advertiserName: string; inviteUrl: string; role: AdvertiserRole },
): Promise<void> {
  const html = render(
    AdvertiserInviteEmail({ ...params, expiresInDays: INVITE_TOKEN_TTL_DAYS }),
  );

  await deliver({
    kind: "advertiser_invite",
    label: "advertiser-invite",
    to,
    subject: `You're invited to join ${params.advertiserName} on rmdig`,
    html,
  });
}

export async function sendAdCreativePendingReviewEmail(
  to: string,
  params: { advertiserName: string; headline: string; reviewUrl: string },
): Promise<void> {
  const html = render(AdCreativePendingReviewEmail(params));

  await deliver({
    kind: "ad_pending_review",
    label: "ad-pending-review",
    to,
    subject: `Ad awaiting review: ${params.headline}`,
    html,
  });
}

const AD_DECISION_SUBJECT: Record<AdCreativeDecision, string> = {
  approved: "Your ad is approved",
  rejected: "An update on your ad",
  changes_requested: "Your ad needs changes",
  suspended: "Your ad is paused",
};

export async function sendAdCreativeDecisionEmail(
  to: string,
  params: { advertiserName: string; headline: string; decision: AdCreativeDecision; note?: string; creativeUrl: string; published?: boolean },
): Promise<void> {
  const html = render(AdCreativeDecisionEmail(params));

  await deliver({
    kind: "ad_decision",
    label: "ad-decision",
    to,
    subject: AD_DECISION_SUBJECT[params.decision],
    html,
    log: { decision: params.decision },
  });
}

export async function sendDataDeletionConfirmEmail(
  to: string,
  params: { confirmUrl: string; expiresInHours: number },
): Promise<void> {
  const html = render(DataDeletionConfirmEmail(params));

  await deliver({
    kind: "deletion_confirm",
    label: "deletion-confirm",
    to,
    subject: "Confirm your data-deletion request",
    html,
  });
}

export async function sendDataDeletionReceivedEmail(
  to: string,
  params: { requestId: string },
): Promise<void> {
  const html = render(DataDeletionReceivedEmail(params));

  await deliver({
    kind: "deletion_received",
    label: "deletion-received",
    to,
    subject: "Your data-deletion request is confirmed",
    html,
  });
}

export async function sendDataDeletionAdminEmail(
  to: string,
  params: { requesterEmail: string; requestId: string; confirmedAtIso: string; dueIso: string; queueUrl: string },
): Promise<void> {
  const html = render(DataDeletionAdminEmail(params));

  await deliver({
    kind: "deletion_admin",
    label: "deletion-admin",
    to,
    subject: "Data-deletion request awaiting fulfillment",
    html,
  });
}

export async function sendDeletionClockEmail(to: string, params: DeletionClockEmailProps): Promise<void> {
  const html = render(DeletionClockEmail(params));
  await deliver({
    kind: "deletion_clock",
    label: "deletion-clock",
    to,
    subject: params.escalated
      ? "Data-deletion requests near their CPA deadline"
      : "Data-deletion requests waiting 30+ days",
    html,
    log: { requests: params.items.length, escalated: params.escalated },
  });
}

export async function sendPlatformInviteEmail(
  to: string,
  params: { inviteUrl: string; roleLabel: string },
): Promise<void> {
  const html = render(
    PlatformInviteEmail({ ...params, expiresInDays: INVITE_TOKEN_TTL_DAYS }),
  );

  await deliver({
    kind: "platform_invite",
    label: "platform-invite",
    to,
    subject: "You're invited to the rmdig staff team",
    html,
  });
}

/** The portal's only restriction email: staff upheld a review request. A lift
 *  is announced by AvServ (contract restrictions.md §6), never here. */
export async function sendRestrictionReviewUpheldEmail(
  to: string,
  params: { feature: string; userReason: string; reviewUrl: string },
): Promise<void> {
  const html = render(RestrictionReviewUpheldEmail(params));

  await deliver({
    kind: "restriction_review_upheld",
    label: "restriction-review",
    to,
    subject: "AvAI - we reviewed your request",
    html,
  });
}

export async function sendSarTermsPendingReviewEmail(
  to: string,
  params: { orgName: string; reviewUrl: string },
): Promise<void> {
  const html = render(SarTermsPendingReviewEmail(params));
  await deliver({
    kind: "sar_terms_pending_review",
    label: "SAR-terms-pending-review",
    to,
    subject: `Team terms awaiting review: ${params.orgName}`,
    html,
  });
}

export async function sendSarTermsDecisionEmail(
  to: string,
  params: { orgName: string; decision: SarTermsDecision; version?: number; note?: string; termsUrl: string },
): Promise<void> {
  const html = render(SarTermsDecisionEmail(params));
  await deliver({
    kind: "sar_terms_decision",
    label: "SAR-terms-decision",
    to,
    subject: params.decision === "published" ? "Your team terms are published" : "Your team terms need changes",
    html,
    log: { decision: params.decision },
  });
}

export async function sendSarAlertNotifyEmail(
  to: string,
  params: { teamName: string; kind: SarAlertNotifyKind; fromAreaUser: boolean; alertsUrl: string; drill?: boolean },
): Promise<void> {
  const html = render(SarAlertNotifyEmail(params));
  // A drill team's drill is marked like AvServ's own drill emails (plan 66).
  const tag = params.drill ? "[DRILL] " : "";
  const subject: Record<SarAlertNotifyKind, string> = {
    overdue: `AvAI alert for ${params.teamName}: missed check-in`,
    send_help: `AvAI alert for ${params.teamName}: Send Help`,
    all_clear: `AvAI alert update for ${params.teamName}: resolved`,
    disregard: `AvAI alert update for ${params.teamName}: retracted`,
  };
  await deliver({ kind: "sar_alert_notify", label: "SAR-alert-notify", to, subject: tag + subject[params.kind], html, log: { alertKind: params.kind, drill: params.drill === true } });
}

export async function sendPatrolReverifyStaffEmail(to: string, params: PatrolReverifyStaffEmailProps): Promise<void> {
  const html = render(PatrolReverifyStaffEmail(params));
  await deliver({
    kind: "patrol_reverify_staff",
    label: "patrol-reverify-staff",
    to,
    subject: params.stage === "lapsed" ? `${params.orgName}: verification lapsed` : `Re-verify ${params.orgName} by ${params.reverifyBy}`,
    html,
    log: { stage: params.stage },
  });
}

export async function sendPatrolReverifyTeamEmail(to: string, params: PatrolReverifyTeamEmailProps): Promise<void> {
  const html = render(PatrolReverifyTeamEmail(params));
  await deliver({
    kind: "patrol_reverify_team",
    label: "patrol-reverify-team",
    to,
    subject: params.stage === "lapsed" ? "Your patrol's AvAI verification lapsed" : "Annual verification for your patrol",
    html,
    log: { stage: params.stage },
  });
}

export async function sendRestrictionReviewRequestedEmail(to: string, reviewUrl: string): Promise<void> {
  const html = render(RestrictionReviewRequestedEmail({ reviewUrl }));
  await deliver({ kind: "restriction_review_requested", label: "restriction-review-requested", to, subject: "A restriction review is waiting", html });
}

export async function sendCollectionSignupEmail(to: string, params: CollectionSignupEmailProps): Promise<void> {
  const html = render(CollectionSignupEmail(params));
  await deliver({
    kind: "collection_signup",
    label: "collection-signup",
    to,
    subject: `Snowpack volunteer sign-up: ${params.name}`,
    html,
  });
}

export async function sendSecurityNoticeEmail(to: string, params: SecurityNoticeEmailProps): Promise<void> {
  const html = render(SecurityNoticeEmail(params));
  await deliver({ kind: "security_notice", label: "security-notice", to, subject: "A security change on your AvAI account", html });
}
