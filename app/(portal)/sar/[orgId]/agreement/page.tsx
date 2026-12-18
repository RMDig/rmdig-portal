import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import Markdown from "react-markdown";

import { auth } from "@/lib/auth";
import { canManageOrg } from "@/lib/auth/org-roles";
import { redirectToSignIn } from "@/lib/auth/sign-in-redirect";
import { db } from "@/lib/db";
import { sarOrgs } from "@/lib/db/schema";
import { formatMountain } from "@/lib/format/time";
import {
  agreementFacts,
  composeAgreement,
  currentParticipationAgreement,
  scheduleAFacts,
  scheduleARows,
  sha256Hex,
} from "@/lib/sar/participation-agreement";

import { AcceptAgreementForm } from "./AcceptAgreementForm";

export const metadata = { title: "Participation Agreement — rmdig" };

// [COUNSEL]: team-facing wording (plan 33 §6.9 F3), for counsel's review before
// the first real team. The Agreement's own text and the sentence beside the
// box are counsel's (lib/sar/participation-agreement/published.ts, plan 81 P7).
// A team's admin reads the Participation Agreement, with Schedule A filled in
// from the team's details, and accepts it for the team (AvServ plan 81 §4).
// rmdig staff approve a team only once it has accepted the current version.
const ACCEPTING = new Set(["pending", "approved", "suspended", "leaving"]);

export default async function AgreementPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const session = await auth();
  if (!session?.user?.id) return redirectToSignIn();
  if (!/^[0-9a-f-]{36}$/i.test(orgId) || !(await canManageOrg(session.user.id, orgId))) redirect("/dashboard");

  const [org] = await db.select({ status: sarOrgs.status }).from(sarOrgs).where(eq(sarOrgs.id, orgId)).limit(1);
  if (!org) redirect("/dashboard");

  const agreement = currentParticipationAgreement();
  const fact = (await agreementFacts([orgId])).get(orgId)!;
  const accepted = fact.accepted;

  const heading = <h1 className="text-2xl font-semibold tracking-tight">Participation Agreement</h1>;
  if (!agreement) {
    return (
      <div className="max-w-3xl space-y-4">
        {heading}
        <p className="text-muted-foreground">
          The Participation Agreement isn&apos;t published yet. rmdig will ask your team&apos;s admins to read and accept
          it here. Your team can&apos;t be approved until it has.
        </p>
      </div>
    );
  }
  if (!ACCEPTING.has(org.status)) {
    return (
      <div className="max-w-3xl space-y-4">
        {heading}
        <p className="text-muted-foreground">Your team isn&apos;t under review or taking part, so there&apos;s nothing to accept.</p>
      </div>
    );
  }

  const facts = await scheduleAFacts(orgId);
  if (!facts) redirect("/dashboard");
  const shown = composeAgreement(agreement, facts.name, scheduleARows(facts));
  const current = accepted?.version === agreement.version;

  return (
    <div className="max-w-3xl space-y-6">
      {heading}
      {accepted ? (
        <p
          className={
            current
              ? "rounded-md border border-green-300 bg-green-50 p-3 text-sm dark:border-green-800 dark:bg-green-950"
              : "rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
          }
        >
          {accepted.signerName} ({accepted.signerTitle}) accepted version {accepted.version} for your team on{" "}
          {formatMountain(new Date(accepted.acceptedAt))}.
          {current ? "" : ` Version ${agreement.version} is now in effect: please read it and accept it for your team.`}
        </p>
      ) : (
        <p className="text-muted-foreground">
          Read the Agreement, check Schedule A (your team&apos;s details as they stand now), then accept it for your team.
          rmdig staff approve your team only once it has. Only your team&apos;s admins can accept, and only someone
          authorized to act for your team should.
        </p>
      )}
      <div className="space-y-4 leading-7 [&_a]:underline [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-6 [&_ol]:list-decimal [&_ul]:list-disc">
        <Markdown skipHtml>{shown.body}</Markdown>
      </div>
      {current ? null : (
        <>
          <p className="text-muted-foreground text-sm">
            rmdig records your name and title as you type them, your account, the time, the Agreement&apos;s version, Schedule A
            as shown above, and a fingerprint of the whole text.
          </p>
          <AcceptAgreementForm orgId={orgId} version={agreement.version} sha256={sha256Hex(shown.text)} assent={shown.assent} />
        </>
      )}
    </div>
  );
}
