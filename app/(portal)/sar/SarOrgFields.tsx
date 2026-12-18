"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PROOF_DOC_LIMIT_LABEL } from "@/lib/blob/proof-limits";
import { authorityDocRequired } from "@/lib/sar/authority-doc";
import {
  defaultOperatingStatus,
  isOrgType,
  OPERATING_STATUSES_BY_ORG_TYPE,
  operatingStatusFitsOrgType,
  type OperatingStatus,
  type OrgType,
} from "@/lib/sar/org-type-status";

// [COUNSEL]: team-facing wording (plan 33 §6.9 F3), for counsel's review before
// the first real team. A change here goes to counsel too.
// Fields shared by the application form (/sar/new) and the resubmit form
// (/sar/[orgId]/edit). Option values mirror the DB enums; labels are inlined so
// these client components never pull the server-only db client into the
// browser bundle. The server re-validates against the enums.

export const ORG_TYPE_OPTIONS = [
  { value: "sar_team", label: "Search & rescue team" },
  { value: "ski_patrol", label: "Ski-area patrol" },
] as const;

// Which of these a type is offered, and in what order, is
// OPERATING_STATUSES_BY_ORG_TYPE. A patrol employed by its ski area picks
// "other" and describes itself, so its label says so.
const OPERATING_STATUS_LABELS: Record<OperatingStatus, string> = {
  county_sar: "County search & rescue",
  state_sar: "State search & rescue",
  "501c3": "501(c)(3) nonprofit",
  nonprofit: "Other nonprofit",
  volunteer_group: "Volunteer group",
  other: "Other",
};
const PATROL_OTHER_LABEL = "Employed by the ski area, or other";

export type FieldErrors = Record<string, string[] | undefined> | undefined;

export type OrgFieldValues = {
  orgType: OrgType;
  name: string;
  description: string;
  operatingStatus: string;
  operatingStatusOther: string;
  contactName: string;
  contactEmail: string;
  regionName: string;
};

export const EMPTY_ORG_FIELDS: OrgFieldValues = {
  orgType: "sar_team",
  name: "",
  description: "",
  operatingStatus: "county_sar",
  operatingStatusOther: "",
  contactName: "",
  contactEmail: "",
  regionName: "",
};

export function FieldError({ errors }: { errors?: string[] }) {
  if (!errors?.length) return null;
  return <p className="text-xs text-red-700 dark:text-red-400">{errors.join(", ")}</p>;
}

const selectClass = "border-input bg-transparent flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs";

export function OrgDetailsFields({
  initial,
  fieldErrors,
  onOrgTypeChange,
  onOperatingStatusChange,
}: {
  initial: OrgFieldValues;
  fieldErrors: FieldErrors;
  onOrgTypeChange?: (v: OrgType) => void;
  onOperatingStatusChange?: (v: string) => void;
}) {
  const [orgType, setOrgType] = useState<OrgType>(initial.orgType);
  const [operatingStatus, setOperatingStatus] = useState(initial.operatingStatus);
  function changeOrgType(value: string) {
    if (!isOrgType(value)) return; // only the options below can be chosen
    setOrgType(value);
    // Keep the status if it still fits; a patrol can't stay "County search & rescue".
    if (!operatingStatusFitsOrgType(value, operatingStatus)) changeOperatingStatus(defaultOperatingStatus(value));
    onOrgTypeChange?.(value);
  }
  function changeOperatingStatus(value: string) {
    setOperatingStatus(value);
    onOperatingStatusChange?.(value);
  }
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-medium">Organization</h2>
      <div className="space-y-2">
        <Label htmlFor="orgType">Type</Label>
        <select
          id="orgType"
          name="orgType"
          value={orgType}
          onChange={(e) => changeOrgType(e.target.value)}
          className={selectClass}
        >
          {ORG_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <FieldError errors={fieldErrors?.orgType} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="name">Organization name</Label>
        <Input id="name" name="name" required defaultValue={initial.name} aria-invalid={!!fieldErrors?.name} />
        <FieldError errors={fieldErrors?.name} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Public description (optional)</Label>
        <textarea
          id="description"
          name="description"
          rows={3}
          defaultValue={initial.description}
          className="border-input bg-transparent flex w-full rounded-md border px-3 py-2 text-sm shadow-xs"
          aria-invalid={!!fieldErrors?.description}
        />
        <FieldError errors={fieldErrors?.description} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="operatingStatus">Operating status</Label>
        <select
          id="operatingStatus"
          name="operatingStatus"
          value={operatingStatus}
          onChange={(e) => changeOperatingStatus(e.target.value)}
          className={selectClass}
        >
          {OPERATING_STATUSES_BY_ORG_TYPE[orgType].map((value) => (
            <option key={value} value={value}>
              {orgType === "ski_patrol" && value === "other" ? PATROL_OTHER_LABEL : OPERATING_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
        <FieldError errors={fieldErrors?.operatingStatus} />
      </div>
      {operatingStatus === "other" ? (
        <div className="space-y-2">
          <Label htmlFor="operatingStatusOther">Describe your organization type</Label>
          <Input
            id="operatingStatusOther"
            name="operatingStatusOther"
            defaultValue={initial.operatingStatusOther}
            placeholder={orgType === "ski_patrol" ? "e.g. Paid patrol employed by the ski area" : undefined}
            aria-invalid={!!fieldErrors?.operatingStatusOther}
          />
          <FieldError errors={fieldErrors?.operatingStatusOther} />
        </div>
      ) : null}
    </section>
  );
}

export function ContactFields({ initial, fieldErrors }: { initial: OrgFieldValues; fieldErrors: FieldErrors }) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="contactName">Contact name</Label>
        <Input
          id="contactName"
          name="contactName"
          required
          defaultValue={initial.contactName}
          aria-invalid={!!fieldErrors?.contactName}
        />
        <FieldError errors={fieldErrors?.contactName} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="contactEmail">Contact email</Label>
        <Input
          id="contactEmail"
          name="contactEmail"
          type="email"
          required
          defaultValue={initial.contactEmail}
          aria-invalid={!!fieldErrors?.contactEmail}
        />
        <FieldError errors={fieldErrors?.contactEmail} />
      </div>
    </>
  );
}

/** What counts as proof differs by type; patrols are also called back. */
export function ProofHint({ orgType }: { orgType: string }) {
  return (
    <p className="text-muted-foreground text-sm">
      {orgType === "ski_patrol"
        ? "A letter from the ski area naming your patrol, or a similar document. Before approving, we'll call the ski area's published phone number to confirm."
        : "A county registration letter, 501(c)(3) determination, or similar."}{" "}
      PDF, PNG, or JPG. Your documents together can be up to {PROOF_DOC_LIMIT_LABEL}.
    </p>
  );
}

/** Proof of authority (AvServ plan 81 D3): what to send for this type and
 *  status, and whether it's required (lib/sar/authority-doc.ts). */
export function AuthorityHint({ orgType, operatingStatus }: { orgType: OrgType; operatingStatus: string }) {
  const text = !authorityDocRequired({ orgType, operatingStatus })
    ? "Optional for your organization type. If your team has one, a resolution of its governing body or a letter from the official it answers to."
    : orgType === "ski_patrol"
      ? "Required. A letter from your ski area consenting to your patrol taking part."
      : "Required. A resolution of your team's governing body, or a letter from your sheriff's office or another responsible official.";
  return (
    <p className="text-muted-foreground text-sm">
      {text} PDF, PNG, or JPG. Your documents together can be up to {PROOF_DOC_LIMIT_LABEL}.
    </p>
  );
}

// Plain description of the service area: no routing claim, since nothing
// routes alerts to organizations yet (docs/plans/33 §1).
export const SERVICE_AREA_HELP =
  "Draw the area your team serves. Our staff review it with your application.";
