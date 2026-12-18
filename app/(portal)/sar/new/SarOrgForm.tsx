"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { VerifiedPhoneField } from "@/components/portal/VerifiedPhoneField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  AuthorityHint,
  ContactFields,
  EMPTY_ORG_FIELDS,
  FieldError,
  OrgDetailsFields,
  ProofHint,
  SERVICE_AREA_HELP,
} from "../SarOrgFields";
import { authorityDocRequired } from "@/lib/sar/authority-doc";
import { defaultOperatingStatus, type OrgType } from "@/lib/sar/org-type-status";

import { createSarOrgAction } from "./actions";
import { submitWithoutReset } from "@/components/forms/submit-without-reset";
import { AreaEditor } from "../AreaEditor";
import { ProofDocInput } from "../ProofDocInput";

// [COUNSEL]: team-facing wording (plan 33 §6.9 F3), for counsel's review before
// the first real team. A change here goes to counsel too.
export function SarOrgForm({
  phoneVerifyEnabled,
  initialOrgType,
}: {
  phoneVerifyEnabled: boolean;
  initialOrgType: OrgType;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(createSarOrgAction, null);
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  const [orgType, setOrgType] = useState<OrgType>(initialOrgType);
  const [operatingStatus, setOperatingStatus] = useState<string>(defaultOperatingStatus(initialOrgType));
  // The two documents share one size cap (lib/blob/proof-limits.ts).
  const [proofBytes, setProofBytes] = useState(0);
  const [authorityBytes, setAuthorityBytes] = useState(0);
  // A rejected submit keeps everything, the chosen file included.
  const values = {
    ...EMPTY_ORG_FIELDS,
    orgType: initialOrgType,
    operatingStatus: defaultOperatingStatus(initialOrgType),
  };

  useEffect(() => {
    if (state?.ok) router.push("/sar/pending");
  }, [state, router]);

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-8">
      <OrgDetailsFields
        initial={values}
        fieldErrors={fieldErrors}
        onOrgTypeChange={setOrgType}
        onOperatingStatusChange={setOperatingStatus}
      />

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Primary contact</h2>
        <ContactFields initial={values} fieldErrors={fieldErrors} />
        <VerifiedPhoneField enabled={phoneVerifyEnabled} fieldErrors={fieldErrors} />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Service area</h2>
        <p className="text-muted-foreground text-sm">{SERVICE_AREA_HELP}</p>
        <AreaEditor orgId={null} />
        <FieldError errors={fieldErrors?.region} />
        <div className="space-y-2">
          <Label htmlFor="regionName">Region name (optional)</Label>
          <Input
            id="regionName"
            name="regionName"
            defaultValue={values.regionName}
            placeholder="e.g. San Juan County, CO"
            aria-invalid={!!fieldErrors?.regionName}
          />
          <FieldError errors={fieldErrors?.regionName} />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Proof of operating status</h2>
        <ProofHint orgType={orgType} />
        <ProofDocInput
          required
          serverErrors={fieldErrors?.proofDoc}
          otherBytes={authorityBytes}
          onBytesChange={setProofBytes}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Proof of authority</h2>
        <AuthorityHint orgType={orgType} operatingStatus={operatingStatus} />
        <ProofDocInput
          name="authorityDoc"
          required={authorityDocRequired({ orgType, operatingStatus })}
          ariaLabel="Proof-of-authority document"
          missingLabel="your proof-of-authority document"
          serverErrors={fieldErrors?.authorityDoc}
          otherBytes={proofBytes}
          onBytesChange={setAuthorityBytes}
        />
      </section>

      <section className="space-y-3">
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
          <strong>Terms under review by counsel.</strong> By submitting, you confirm you&apos;re
          authorized to represent this organization and that the information is accurate. Final terms
          of service will be provided before approval.
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="tosAccepted" className="mt-0.5" />
          <span>I&apos;m authorized to register this organization and accept the draft terms above.</span>
        </label>
        <FieldError errors={fieldErrors?.tosAccepted} />
      </section>

      {state && !state.ok && !fieldErrors ? (
        <p className="text-sm text-red-700 dark:text-red-400">{state.error}</p>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}
