import { proofDocProblem, proofDocsTotalProblem } from "../blob/proof-limits";
import { ProofDocError, uploadProofDoc } from "../blob/upload";

// The two documents an application carries (AvServ plan 81 D3): proof of
// organization (`proofDoc`) and proof of authority (`authorityDoc`). Shared by
// the create and resubmit actions. Every check runs before any upload, so a
// bad pair uploads nothing; the browser runs the same checks first
// (ProofDocInput), these are the gate.

export type ApplicationDocField = "proofDoc" | "authorityDoc";

const MISSING: Record<ApplicationDocField, string> = {
  proofDoc: "your proof-of-status document",
  authorityDoc: "your proof-of-authority document",
};

export interface ChosenDocs {
  proofDoc: File | null;
  authorityDoc: File | null;
}

export type DocsCheck =
  | { ok: true; docs: ChosenDocs }
  | { ok: false; fieldErrors: Partial<Record<ApplicationDocField, string[]>> };

/** The files in the form, checked. An empty file input means "none chosen";
 *  `required` says which must be there. */
export function checkApplicationDocs(formData: FormData, required: Record<ApplicationDocField, boolean>): DocsCheck {
  const docs: ChosenDocs = { proofDoc: chosen(formData, "proofDoc"), authorityDoc: chosen(formData, "authorityDoc") };
  const fieldErrors: Partial<Record<ApplicationDocField, string[]>> = {};
  for (const field of ["proofDoc", "authorityDoc"] as const) {
    const file = docs[field];
    const problem = file ? proofDocProblem(file, MISSING[field]) : required[field] ? `Attach ${MISSING[field]}.` : null;
    if (problem) fieldErrors[field] = [problem];
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  const total = proofDocsTotalProblem([docs.proofDoc?.size ?? 0, docs.authorityDoc?.size ?? 0]);
  if (total) return { ok: false, fieldErrors: { proofDoc: [total], authorityDoc: [total] } };
  return { ok: true, docs };
}

function chosen(formData: FormData, field: ApplicationDocField): File | null {
  const value = formData.get(field);
  return value instanceof File && value.size > 0 ? value : null;
}

export interface UploadedDocs {
  proofDocUrl?: string;
  authorityDocUrl?: string;
}

/** Uploads the chosen documents. A ProofDocError carries the field it's
 *  about; anything else (misconfigured Blob, network) is the caller's to log.
 *  A later failure leaves an earlier upload orphaned, as a failed transaction
 *  already does: rarer than a failed upload blocking the submission. */
export async function uploadApplicationDocs(docs: ChosenDocs): Promise<UploadedDocs> {
  const out: UploadedDocs = {};
  if (docs.proofDoc) out.proofDocUrl = (await uploadAs("proofDoc", docs.proofDoc)).url;
  if (docs.authorityDoc) out.authorityDocUrl = (await uploadAs("authorityDoc", docs.authorityDoc)).url;
  return out;
}

export class ApplicationDocError extends ProofDocError {
  constructor(
    readonly field: ApplicationDocField,
    message: string,
  ) {
    super(message);
    this.name = "ApplicationDocError";
  }
}

async function uploadAs(field: ApplicationDocField, file: File) {
  try {
    return await uploadProofDoc(file);
  } catch (err) {
    if (err instanceof ProofDocError) throw new ApplicationDocError(field, err.message);
    throw err;
  }
}
