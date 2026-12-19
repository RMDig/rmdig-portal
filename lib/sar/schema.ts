import { z } from "zod";

import { operatingStatus, orgType } from "../db/schema";
import { APPLICATION_DECLARATION, declarationField } from "./application-declaration";
import { RegionPolygonSchema } from "./geo";
import { operatingStatusFitsOrgType, type OrgType } from "./org-type-status";
import { SERVICE_AREA_LABEL_MAX } from "./sync-body";

// Shared validation for the SAR org creation form (/sar/new). The server action
// validates submitted FormData against this; the client form mirrors the same
// rules. Field names match the form's FormData keys. The proof document is a
// File and is validated separately in lib/blob/upload.ts — a File can't
// round-trip through Zod from FormData cleanly.

// Operating-status options derived from the DB enum so the form, the action, and
// the column never drift. `other` requires the free-text detail (refine below).
export const operatingStatusValues = operatingStatus.enumValues;
export const orgTypeValues = orgType.enumValues;

// Optional free-text field from FormData: an empty string (the browser sends ""
// for a blank input) collapses to undefined so it stores as NULL, not "".
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max).optional(),
  );

// The map serializes the drawn polygon to a JSON string in a hidden field. Parse
// it, then validate the GeoJSON, so a missing or garbled region is a plain
// field-level error on `region` rather than a 500 deep in the insert.
export const REGION_MISSING = "Draw your service area on the map, or enter its corner points.";
const REGION_UNREADABLE = "That service area couldn't be read. Clear the drawing and draw it again.";

const regionField = z
  .preprocess((v) => {
    if (v === "" || v === undefined || v === null) return undefined;
    if (typeof v !== "string") return v;
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }, z.unknown())
  // RegionPolygonSchema's own messages describe GeoJSON ("expected object,
  // received string"), which a form shouldn't show; it's also used for map
  // reads, so the plain wording lives here (2026-10-08).
  .transform((v, ctx) => {
    if (v === undefined) {
      ctx.addIssue({ code: "custom", message: REGION_MISSING });
      return z.NEVER;
    }
    const parsed = RegionPolygonSchema.safeParse(v);
    if (!parsed.success) {
      ctx.addIssue({ code: "custom", message: REGION_UNREADABLE });
      return z.NEVER;
    }
    return parsed.data;
  });

// Fields an org admin can change while the application is pending. The phone
// is not among them: it was verified at submission, and a new one would need
// verifying again (ask support).
const editableFields = {
  orgType: z.enum(orgTypeValues).default("sar_team"),
  name: z.string().trim().min(1, "Enter your organization's name.").max(200),
  description: optionalText(2000),
  // Sent to AvServ as the area's label, which it caps at 100 characters.
  regionName: optionalText(SERVICE_AREA_LABEL_MAX),
  contactName: z.string().trim().min(1, "Enter a primary contact name.").max(200),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid contact email.").max(320),
  operatingStatus: z.enum(operatingStatusValues),
  operatingStatusOther: optionalText(200),
};

const otherNeedsDetail = <T extends { operatingStatus: string; operatingStatusOther?: string }>(v: T) =>
  v.operatingStatus !== "other" || !!v.operatingStatusOther;

// A patrol can't claim to be county or state SAR (lib/sar/org-type-status.ts);
// the form doesn't offer it, and a hand-made request is refused here.
const statusFitsType = (v: { orgType: OrgType; operatingStatus: string }) =>
  operatingStatusFitsOrgType(v.orgType, v.operatingStatus);
const STATUS_TYPE_MISMATCH = { message: "Choose an operating status that fits a ski-area patrol.", path: ["operatingStatus"] };

/** Resubmitting a pending application. The area is optional: absent means
 *  "keep the one on file"; the proof document is optional the same way. */
export const updateSarOrgSchema = z
  .object({
    ...editableFields,
    region: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), regionField.optional()),
  })
  .refine(otherNeedsDetail, { message: "Describe your organization type.", path: ["operatingStatusOther"] })
  .refine(statusFitsType, STATUS_TYPE_MISMATCH);

export type UpdateSarOrgInput = z.infer<typeof updateSarOrgSchema>;

export const createSarOrgSchema = z
  .object({
    orgType: editableFields.orgType,
    name: z.string().trim().min(1, "Enter your organization's name.").max(200),
    description: optionalText(2000),
    regionName: optionalText(SERVICE_AREA_LABEL_MAX),
    contactName: z.string().trim().min(1, "Enter a primary contact name.").max(200),
    contactEmail: z.string().trim().toLowerCase().email("Enter a valid contact email.").max(320),
    contactPhone: optionalText(40),
    // OTP from the phone-verification step. Optional here — requiredness is
    // decided by requireVerifiedOrgPhone (only when Twilio Verify is
    // configured), not by the schema.
    phoneCode: optionalText(12),
    // The signed note from the form's "Verify" step (lib/phone/proof.ts).
    phoneProof: optionalText(120),
    operatingStatus: z.enum(operatingStatusValues),
    operatingStatusOther: optionalText(200),
    region: regionField,
  })
  // When the type is "other", the free-text detail is required — that's the only
  // thing telling an operator what kind of organization is applying.
  .refine((v) => v.operatingStatus !== "other" || !!v.operatingStatusOther, {
    message: "Describe your organization type.",
    path: ["operatingStatusOther"],
  })
  .refine(statusFitsType, STATUS_TYPE_MISMATCH);

export type CreateSarOrgInput = z.infer<typeof createSarOrgSchema>;

export const DECLARATION_STALE = "The declaration changed since you opened this page. Reload it and read the declaration again.";

/** The applicant's role and the declaration, on submit and on each resubmit
 *  (AvServ plan 81, Application Part 2). Every statement's box must be ticked,
 *  under the version the page showed: an unticked box is absent from FormData,
 *  a ticked one is "on". Parsed beside the org's own schema, so the number of
 *  boxes follows the declaration rather than the schema. */
const applicantRole = z.string().trim().min(1, "Enter your role in the organization.").max(200);

export const applicationDeclarationSchema = z.looseObject({}).transform((v, ctx) => {
  // One pass, so an empty role and an unticked box are both reported at once.
  const role = applicantRole.safeParse(v.applicantRole ?? "");
  if (!role.success) {
    for (const issue of role.error.issues) ctx.addIssue({ code: "custom", path: ["applicantRole"], message: issue.message });
  }
  const version = Number(v.declarationVersion);
  if (version !== APPLICATION_DECLARATION.version) {
    ctx.addIssue({ code: "custom", path: [declarationField(0)], message: DECLARATION_STALE });
  } else {
    APPLICATION_DECLARATION.statements.forEach((_, i) => {
      if (v[declarationField(i)] !== "on") {
        ctx.addIssue({ code: "custom", path: [declarationField(i)], message: "Tick this box to apply." });
      }
    });
  }
  if (!role.success || version !== APPLICATION_DECLARATION.version) return z.NEVER;
  return { applicantRole: role.data, declarationVersion: version };
});

export type ApplicationDeclarationInput = z.infer<typeof applicationDeclarationSchema>;

/** A team's own area edit (plan 33 D3, step 9.4): the drawn area, required. */
export const editSarAreaSchema = z.object({ region: regionField });

/** Registering a drill team from /admin (plan 37 §4.3). SAR type only, no
 *  operating status or proof: nothing outside RMDig is verified. The database
 *  holds the same name rule (sar_orgs_drill_shape). */
export const registerDrillOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter the drill team's name.")
    .max(200)
    .refine((v) => /drill/i.test(v), { message: "A drill team's name must contain \"drill\"." }),
  regionName: optionalText(SERVICE_AREA_LABEL_MAX),
  contactName: z.string().trim().min(1, "Enter a contact name.").max(200),
  contactEmail: z.string().trim().toLowerCase().email("Enter a valid contact email.").max(320),
  contactPhone: optionalText(40),
  phoneCode: optionalText(12),
  phoneProof: optionalText(120),
  region: regionField,
});

export type RegisterDrillOrgInput = z.infer<typeof registerDrillOrgSchema>;
