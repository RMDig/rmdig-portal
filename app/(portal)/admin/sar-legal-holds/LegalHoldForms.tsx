"use client";

import { useActionState } from "react";

import { useSubmittedValues } from "@/components/forms/use-submitted-values";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import { releaseLegalHoldAction, setLegalHoldAction, type LegalHoldResult } from "./actions";

function Outcome({ state }: { state: LegalHoldResult | null }) {
  if (!state) return null;
  return state.ok ? (
    <p className="text-sm text-green-700" role="status">{state.message}</p>
  ) : (
    <p className="text-sm text-red-600" role="alert">{state.error}</p>
  );
}

// Inputs are uncontrolled with capture-on-submit, so React 19's post-action
// reset doesn't wipe a rejected entry.
// `kinds` comes from the page: lib/sar/legal-holds reads the database, so it
// stays out of the client bundle.
export function SetLegalHoldForm({
  orgs,
  kinds,
}: {
  orgs: Array<{ id: string; name: string; status: string }>;
  kinds: Array<{ value: string; label: string }>;
}) {
  const [state, formAction, pending] = useActionState(setLegalHoldAction, null);
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const { values, capture } = useSubmittedValues({ orgId: "", kinds: [] as string[], reason: "" });
  const keep = state && !state.ok ? values : { orgId: "", kinds: [] as string[], reason: "" };

  return (
    <form action={formAction} onSubmit={capture} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="hold-org">Organization</Label>
        <select id="hold-org" name="orgId" defaultValue={keep.orgId} className="w-full rounded-md border bg-transparent p-2 text-sm">
          <option value="">Choose…</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.status})
            </option>
          ))}
        </select>
        {fieldErrors?.orgId ? <p className="text-sm text-red-600">{fieldErrors.orgId[0]}</p> : null}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Kind (each is set and released on its own)</legend>
        {kinds.map((k) => (
          <label key={k.value} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="kinds" value={k.value} defaultChecked={keep.kinds.includes(k.value)} />
            {k.label}
          </label>
        ))}
        {fieldErrors?.kinds ? <p className="text-sm text-red-600">{fieldErrors.kinds[0]}</p> : null}
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="hold-reason">Reason (who asked, and the matter or reference)</Label>
        <textarea id="hold-reason" name="reason" rows={3} maxLength={1000} defaultValue={keep.reason} className="w-full rounded-md border bg-transparent p-2 text-sm" />
        {fieldErrors?.reason ? <p className="text-sm text-red-600">{fieldErrors.reason[0]}</p> : null}
      </div>
      <Button type="submit" disabled={pending}>{pending ? "Setting…" : "Set hold"}</Button>
      <Outcome state={state} />
    </form>
  );
}

export function ReleaseLegalHoldForm({ holdId }: { holdId: string }) {
  const [state, formAction, pending] = useActionState(releaseLegalHoldAction, null);
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const { values, capture } = useSubmittedValues({ releaseReason: "" });

  return (
    <form action={formAction} onSubmit={capture} className="space-y-2">
      <input type="hidden" name="holdId" value={holdId} />
      <Label htmlFor={`release-${holdId}`}>Reason for releasing</Label>
      <textarea
        id={`release-${holdId}`}
        name="releaseReason"
        rows={2}
        maxLength={1000}
        defaultValue={state && !state.ok ? values.releaseReason : ""}
        className="w-full rounded-md border bg-transparent p-2 text-sm"
      />
      {fieldErrors?.releaseReason ? <p className="text-sm text-red-600">{fieldErrors.releaseReason[0]}</p> : null}
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Releasing…" : "Release hold"}</Button>
      <Outcome state={state} />
    </form>
  );
}
