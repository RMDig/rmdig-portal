// The declaration an applicant ticks to apply, or to resubmit, for a SAR org
// (AvServ plan 81, Application Part 2). The portal records who ticked it, when,
// and the exact wording shown (sar_application_declarations), so the form and
// the server both build that wording from here. Pure: the client form imports it.
//
// [COUNSEL]: version 1 is the form's wording as it stood before declarations
// were recorded, kept word for word. Counsel's declaration replaces it as a
// new version (plan 81 P7); a change to any word is a new version.

export interface ApplicationDeclaration {
  version: number;
  /** Shown above the boxes. */
  notice: string;
  /** One box each; every one must be ticked. */
  statements: readonly string[];
}

export const APPLICATION_DECLARATION: ApplicationDeclaration = {
  version: 1,
  notice:
    "Terms under review by counsel. By submitting, you confirm you're authorized to represent this organization and that the information is accurate. Final terms of service will be provided before approval.",
  statements: ["I'm authorized to register this organization and accept the draft terms above."],
};

/** The form field for statement `i` (0-based). */
export const declarationField = (i: number) => `declaration${i + 1}`;

/** The wording as recorded: the notice, then each statement as ticked. */
export function declarationText(d: ApplicationDeclaration): string {
  return [d.notice, ...d.statements.map((s) => `[x] ${s}`)].join("\n\n");
}
