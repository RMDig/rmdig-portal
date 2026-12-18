"use client";

import { useActionState } from "react";

import { useSubmittedValues } from "@/components/forms/use-submitted-values";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { acceptAgreementAction, type AcceptResult } from "./actions";

// Uncontrolled inputs with capture-on-submit, so React 19's post-action reset
// keeps what the signer typed when the action sends back an error. The box is
// asked for again. On success the page re-renders with the acceptance, and
// this form is gone.
export function AcceptAgreementForm({ orgId, version, sha256, assent }: { orgId: string; version: number; sha256: string; assent: string }) {
  const [state, formAction, pending] = useActionState<AcceptResult | null, FormData>(acceptAgreementAction.bind(null, orgId), null);
  const { values, capture } = useSubmittedValues({ signerName: "", signerTitle: "" });
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const returnTo = encodeURIComponent(`/sar/${orgId}/agreement`);

  return (
    <form action={formAction} onSubmit={capture} className="space-y-4 rounded-md border p-4">
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="sha256" value={sha256} />
      <div className="space-y-2">
        <Label htmlFor="signer-name">Your full name</Label>
        <Input id="signer-name" name="signerName" autoComplete="name" maxLength={200} defaultValue={values.signerName} />
        {fieldErrors?.signerName ? <p className="text-sm text-red-600">{fieldErrors.signerName[0]}</p> : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signer-title">Your title or role in the team</Label>
        <Input id="signer-title" name="signerTitle" autoComplete="organization-title" maxLength={200} defaultValue={values.signerTitle} />
        {fieldErrors?.signerTitle ? <p className="text-sm text-red-600">{fieldErrors.signerTitle[0]}</p> : null}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-1" />
        <span>{assent}</span>
      </label>
      {fieldErrors?.confirm ? <p className="text-sm text-red-600">{fieldErrors.confirm[0]}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Recording…" : "Accept for the team"}
      </Button>
      {state && !state.ok ? (
        <p role="alert" className="text-sm text-red-600">
          {state.error}{" "}
          {state.reauth ? (
            <a className="underline" href={`/settings/reauth?returnTo=${returnTo}`}>
              Sign in again
            </a>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}
