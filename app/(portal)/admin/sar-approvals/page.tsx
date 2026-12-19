import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { redirectToSignIn } from "@/lib/auth/sign-in-redirect";
import { getOrgMemberships } from "@/lib/auth/org-roles";
import { isSarApprover } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { sarOrgs, sarOrgSync, users } from "@/lib/db/schema";
import { SKIP_LABEL, type SkipReason } from "@/lib/sar/sync-body";
import { activationViews } from "@/lib/sar/activation-checklist";
import { latestDeclarations } from "@/lib/sar/declarations";
import { getRegionAsGeoJson } from "@/lib/sar/geo";
import { type PendingOrg, SarApprovalRow } from "./SarApprovalRow";

export const metadata = {
  title: "SAR approvals — rmdig",
};

// Reviewable lifecycle states, in display priority (pending first — those need
// action). Rejected orgs are terminal and omitted.
const STATUS_ORDER: Record<string, number> = { pending: 0, approved: 1, leaving: 2, suspended: 3 };

export default async function SarApprovalsPage() {
  // The /admin route is staff-gated; re-check here so a direct URL can't reach
  // the queue, and so a write can never trust the layout (docs/plans/06).
  const session = await auth();
  if (!session?.user) {
    return redirectToSignIn();
  }
  // The queue is the SAR approvers' alone (CLAUDE.md §0; lib/auth/roles.ts).
  if (!(await isSarApprover(session.user.id))) {
    redirect("/admin");
  }
  const myOrgs = new Set((await getOrgMemberships(session.user.id)).map((m) => m.orgId));

  const reviewable = await db
    .select({
      id: sarOrgs.id,
      name: sarOrgs.name,
      status: sarOrgs.status,
      orgType: sarOrgs.orgType,
      submitterEmail: users.email,
      submittedAt: sarOrgs.createdAt,
      operatingStatus: sarOrgs.operatingStatus,
      operatingStatusOther: sarOrgs.operatingStatusOther,
      // Whether one is on file, never its URL: rows reach the browser, and
      // documents open only through the staff route.
      hasAuthorityDoc: sql<boolean>`${sarOrgs.authorityDocUrl} IS NOT NULL`,
      regionName: sarOrgs.regionName,
      reverifyBy: sarOrgs.reverifyBy,
      reviewRevision: sarOrgs.reviewRevision,
      createdByUserId: sarOrgs.createdByUserId,
      maxActiveCheckouts: sarOrgs.maxActiveCheckouts,
    })
    .from(sarOrgs)
    .innerJoin(users, eq(users.id, sarOrgs.createdByUserId))
    // Drill teams have their own page (/admin/sar-drill) and are never approved
    // (plan 37 rule 6).
    .where(and(inArray(sarOrgs.status, ["pending", "approved", "leaving", "suspended"]), eq(sarOrgs.isDrill, false)))
    .orderBy(asc(sarOrgs.createdAt));

  // The region lives in a raw PostGIS column read via lib/sar/geo. Few orgs are
  // in play at once, so a read per row is fine.
  const syncRows = reviewable.length
    ? await db.select().from(sarOrgSync).where(inArray(sarOrgSync.orgId, reviewable.map((o) => o.id)))
    : [];
  // The checklist and test for every pending team at once: a few queries,
  // however long the queue (one connection per lambda, lib/db).
  const activation = await activationViews(reviewable.filter((o) => o.status === "pending").map((o) => o.id), new Date());
  const declarations = await latestDeclarations(reviewable.map((o) => o.id));
  const rows: PendingOrg[] = await Promise.all(
    reviewable.map(async ({ createdByUserId, maxActiveCheckouts, ...o }) => ({
      ...o,
      // The action refuses it too; this only explains the missing button.
      conflictOfInterest:
        createdByUserId === session.user.id ? ("submitted" as const) : myOrgs.has(o.id) ? ("member" as const) : null,
      submittedAt: o.submittedAt.toISOString(),
      reverifyBy: o.reverifyBy?.toISOString() ?? null,
      region: await getRegionAsGeoJson(o.id),
      activation: activation.get(o.id)?.facts ?? null,
      testAlert: activation.get(o.id)?.testAlert ?? null,
      // None for an org that applied before declarations were recorded.
      declaration: declarations.get(o.id) ?? null,
      sync: syncRows
        .filter((s) => s.orgId === o.id)
        .map((s) => ({
          node: s.node,
          revision: s.revision,
          outcome: s.outcome,
          detail:
            (s.outcome === "error"
              ? `failed (${s.errorCode})`
              : s.outcome === "skipped"
                ? (SKIP_LABEL[s.unusableReason as SkipReason] ?? s.unusableReason ?? "skipped")
                : s.usable
                  ? "usable"
                  : `not usable${s.unusableReason ? ` (${s.unusableReason})` : ""}`) +
            // The node's own last read (plan 33 §6.9 F4).
            (s.remedy ? `; fix: ${s.remedy}` : "") +
            (s.waitingAlerts ? `; ${s.waitingAlerts} alert${s.waitingAlerts === 1 ? "" : "s"} waiting` : "") +
            // Its check-outs, against the team's own limit (plan 33 9.7).
            (s.activeCheckouts !== null ? `; ${s.activeCheckouts} check-out${s.activeCheckouts === 1 ? "" : "s"}${maxActiveCheckouts !== null ? ` of ${maxActiveCheckouts}` : ""}` : "") +
            (s.overCapacity ? "; over capacity" : "") +
            (s.viewError ? `; last read failed (${s.viewError})` : ""),
          syncedAt: s.syncedAt?.toISOString() ?? null,
        })),
    })),
  );
  // Pending first (they need action), then approved, then suspended.
  rows.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9));

  const pendingCount = rows.filter((r) => r.status === "pending").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">SAR approvals</h1>
        <p className="text-muted-foreground mt-1">
          {pendingCount} application{pendingCount === 1 ? "" : "s"} awaiting review
          {rows.length > pendingCount ? ` · ${rows.length - pendingCount} active or suspended` : ""}.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-muted-foreground rounded-md border px-4 py-8 text-center text-sm">
          No teams to review right now.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {rows.map((org) => (
            <SarApprovalRow key={org.id} org={org} />
          ))}
        </ul>
      )}
    </div>
  );
}
