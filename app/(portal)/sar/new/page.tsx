import { phoneVerificationEnabled } from "@/lib/phone/verify";
import { orgTypeFromQuery } from "@/lib/sar/org-type-status";

import { SarOrgForm } from "./SarOrgForm";

// [COUNSEL]: team-facing wording (plan 33 §6.9 F3), for counsel's review before
// the first real team. A change here goes to counsel too.
export const metadata = {
  title: "Register a search & rescue team or ski patrol — rmdig",
};

// `?type=ski_patrol` preselects a patrol: the link sent to a resort, so its
// patrol doesn't register as a SAR team by leaving the default.
export default async function SarNewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initialOrgType = orgTypeFromQuery((await searchParams).type);
  // Auth + MFA are enforced by the (portal) layout; createSarOrgAction re-checks
  // auth and email verification on submit (never trust a layout to gate a write).
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Register a search &amp; rescue team or ski patrol</h1>
        <p className="text-muted-foreground mt-1">
          Tell us about your team, draw your service area, and attach proof of operating status.
          We&apos;ll review your application before approving it.
        </p>
      </div>
      <SarOrgForm phoneVerifyEnabled={phoneVerificationEnabled()} initialOrgType={initialOrgType} />
    </div>
  );
}
