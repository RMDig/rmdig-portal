import { redirect } from "next/navigation";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { hasPlatformRole } from "@/lib/auth/roles";
import { redirectToSignIn } from "@/lib/auth/sign-in-redirect";
import { formatMountain } from "@/lib/format/time";
import { erasureHeldRequestCounts, holdableOrgs, LEGAL_HOLD_KIND_LABEL, openLegalHolds, recentlyReleasedLegalHolds } from "@/lib/sar/legal-holds";

import { ReleaseLegalHoldForm, SetLegalHoldForm } from "./LegalHoldForms";

export const metadata = { title: "Legal holds — rmdig admin" };

// Legal holds on SAR orgs (docs/runbook.md "Legal holds"). rmdig_admin only.
export default async function LegalHoldsPage() {
  const session = await auth();
  if (!session?.user?.id) return redirectToSignIn();
  if (!(await hasPlatformRole(session.user.id, "rmdig_admin"))) redirect("/admin");

  const [open, released, orgs, keptFor] = await Promise.all([openLegalHolds(), recentlyReleasedLegalHolds(), holdableOrgs(), erasureHeldRequestCounts()]);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Legal holds</h1>
        <p className="text-sm text-muted-foreground">
          A retention hold stops scheduled deletion of a team&apos;s records and proof documents. An
          erasure hold keeps that team&apos;s copies of a user&apos;s data when the user asks for
          deletion (the deletion queue notes what was kept, and releasing the hold deletes it). Set
          each kind only when counsel or a legal request asks for it, and release it when they say
          it&apos;s over. Every open hold is emailed to platform administrators each Monday.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Open holds ({open.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {open.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : null}
          {open.map((h) => (
            <div key={h.id} className="space-y-2 border-b pb-4 last:border-0">
              <p className="font-medium">
                {h.orgName} <span className="text-sm text-muted-foreground">({h.orgStatus})</span>
              </p>
              <p className="text-sm">{LEGAL_HOLD_KIND_LABEL[h.kind]}</p>
              <p className="text-sm text-muted-foreground">
                Set {formatMountain(h.setAt)} by {h.setBy ?? "a removed account"}: {h.reason}
              </p>
              {h.kind === "erasure" ? <KeptCopies requests={keptFor.get(h.orgId) ?? 0} /> : null}
              <ReleaseLegalHoldForm holdId={h.id} />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Set a hold</CardTitle>
          <CardDescription>Drill teams aren&apos;t listed: nothing of theirs is deleted on a schedule.</CardDescription>
        </CardHeader>
        <CardContent>
          <SetLegalHoldForm orgs={orgs} kinds={Object.entries(LEGAL_HOLD_KIND_LABEL).map(([value, label]) => ({ value, label }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recently released</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {released.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : null}
          {released.map((h) => (
            <div key={h.id} className="text-sm">
              <p className="font-medium">
                {h.orgName}: {LEGAL_HOLD_KIND_LABEL[h.kind]}
              </p>
              <p className="text-muted-foreground">
                Set {formatMountain(h.setAt)} by {h.setBy ?? "a removed account"}: {h.reason}
              </p>
              <p className="text-muted-foreground">
                Released {h.releasedAt ? formatMountain(h.releasedAt) : ""} by {h.releasedBy ?? "a removed account"}: {h.releaseReason}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function KeptCopies({ requests }: { requests: number }) {
  if (requests === 0) return <p className="text-sm text-muted-foreground">Keeping no deletion request&apos;s copies yet.</p>;
  return (
    <p className="text-sm">
      Keeping copies for {requests} deletion {requests === 1 ? "request" : "requests"}. Releasing the hold deletes them.
    </p>
  );
}
