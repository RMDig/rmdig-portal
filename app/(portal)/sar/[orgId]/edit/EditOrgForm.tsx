"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import type { DrawnPolygon } from "@/components/map/RegionDrawMap";
import RegionPreviewMap, { type PreviewPolygon } from "@/components/map/RegionPreviewMap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { authorityDocRequired } from "@/lib/sar/authority-doc";

import {
  AuthorityHint,
  ContactFields,
  FieldError,
  OrgDetailsFields,
  ProofHint,
  SERVICE_AREA_HELP,
  type OrgFieldValues,
} from "../../SarOrgFields";
import { AreaEditor } from "../../AreaEditor";
import { DeclarationFields } from "../../DeclarationFields";
import { ProofDocInput } from "../../ProofDocInput";
import { updateSarOrgAction } from "./actions";
import { submitWithoutReset } from "@/components/forms/submit-without-reset";

// Edit and resubmit a pending application. Inputs are uncontrolled with
// defaultValue, so a rejected submit keeps what was typed. The area and proof
// document are kept unless replaced. The applicant declares again each time.
export function EditOrgForm({
  orgId,
  initial,
  region,
  contactPhone,
  hasAuthorityDoc,
  applicantRole,
}: {
  orgId: string;
  initial: OrgFieldValues;
  region: PreviewPolygon | null;
  contactPhone: string | null;
  hasAuthorityDoc: boolean;
  /** The role this admin gave last time, if any. */
  applicantRole: string;
}) {
  const [state, formAction, pending] = useActionState(updateSarOrgAction.bind(null, orgId), null);
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const [orgType, setOrgType] = useState(initial.orgType);
  const [operatingStatus, setOperatingStatus] = useState(initial.operatingStatus);
  // The two documents share one size cap (lib/blob/proof-limits.ts).
  const [proofBytes, setProofBytes] = useState(0);
  const [authorityBytes, setAuthorityBytes] = useState(0);
  // Edits, and a newly chosen document, survive a rejected resubmit.
  const values = initial;
  const [redraw, setRedraw] = useState(region === null);
  const [newRegion, setNewRegion] = useState<DrawnPolygon | null>(null);

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <p className="rounded-md border border-green-300 bg-green-50 p-4 text-sm dark:border-green-800 dark:bg-green-950">
          Your application was resubmitted. We&apos;ll email you when there&apos;s a decision.
        </p>
        <Button asChild variant="outline">
          <Link href="/sar/pending">See its status</Link>
        </Button>
      </div>
    );
  }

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
        <p className="text-muted-foreground text-sm">
          Phone: {contactPhone ?? "none on file"}. To change a verified phone number, contact support.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Service area</h2>
        <p className="text-muted-foreground text-sm">{SERVICE_AREA_HELP}</p>
        {redraw ? (
          <>
            <AreaEditor orgId={orgId} onChange={(c) => setNewRegion(c.area)} />
            {region ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setRedraw(false);
                  setNewRegion(null);
                }}
              >
                Keep the current area
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <RegionPreviewMap polygon={region} />
            <Button type="button" variant="outline" size="sm" onClick={() => setRedraw(true)}>
              Redraw the area
            </Button>
          </>
        )}
        <FieldError errors={fieldErrors?.region} />
        <div className="space-y-2">
          <Label htmlFor="regionName">Region name (optional)</Label>
          <Input id="regionName" name="regionName" defaultValue={values.regionName} />
          <FieldError errors={fieldErrors?.regionName} />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Proof of operating status</h2>
        <ProofHint orgType={orgType} />
        <p className="text-muted-foreground text-sm">Your current document stays unless you attach a new one.</p>
        <ProofDocInput
          required={false}
          ariaLabel="Replace proof document (optional)"
          serverErrors={fieldErrors?.proofDoc}
          otherBytes={authorityBytes}
          onBytesChange={setProofBytes}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Proof of authority</h2>
        <AuthorityHint orgType={orgType} operatingStatus={operatingStatus} />
        {hasAuthorityDoc ? (
          <p className="text-muted-foreground text-sm">Your current document stays unless you attach a new one.</p>
        ) : null}
        <ProofDocInput
          name="authorityDoc"
          required={!hasAuthorityDoc && authorityDocRequired({ orgType, operatingStatus })}
          ariaLabel={hasAuthorityDoc ? "Replace proof-of-authority document (optional)" : "Proof-of-authority document"}
          missingLabel="your proof-of-authority document"
          serverErrors={fieldErrors?.authorityDoc}
          otherBytes={proofBytes}
          onBytesChange={setAuthorityBytes}
        />
      </section>

      <DeclarationFields defaultRole={applicantRole} fieldErrors={fieldErrors} />

      {state && !state.ok && !fieldErrors ? <p className="text-sm text-red-700 dark:text-red-400">{state.error}</p> : null}
      <Button type="submit" disabled={pending || (redraw && !newRegion && !region)}>
        {pending ? "Resubmitting…" : "Save and resubmit"}
      </Button>
    </form>
  );
}
