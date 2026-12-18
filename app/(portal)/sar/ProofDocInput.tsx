"use client";

import { useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { PROOF_DOC_ACCEPT, proofDocProblem, proofDocsTotalProblem } from "@/lib/blob/proof-limits";

import { FieldError } from "./SarOrgFields";

// A proof-document file input for /sar/new and the edit-and-resubmit form:
// proof of organization (`proofDoc`) and proof of authority (`authorityDoc`).
// It checks the file as soon as it's chosen and clears one that can't be sent,
// so an oversized document gets a hint here instead of the request failing
// (Next.js refuses an over-limit body before the server action runs, which
// shows the error page). The server re-checks in lib/blob/upload.ts.
//
// The native input is visually hidden but stays in the form, so keyboard
// focus, the browser's "required" check and the upload all still use it; the
// visible control is an outlined button (its label), with the chosen file's
// name on its own line below.
//
// The two documents share one size cap (lib/blob/proof-limits.ts), so each
// input reports its file's size and is told the other's: a file that pushes
// the pair over the cap is turned away here like an oversized one.
export function ProofDocInput({
  name = "proofDoc",
  required,
  ariaLabel,
  missingLabel,
  serverErrors,
  otherBytes = 0,
  onBytesChange,
}: {
  name?: "proofDoc" | "authorityDoc";
  required: boolean;
  ariaLabel?: string;
  /** Names the document in the "attach" message. */
  missingLabel?: string;
  serverErrors?: string[];
  /** The size of the other document already chosen, if any. */
  otherBytes?: number;
  onBytesChange?: (bytes: number) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const errors = problem ? [problem] : serverErrors;

  return (
    <div className="space-y-2">
      <input
        id={name}
        name={name}
        type="file"
        accept={PROOF_DOC_ACCEPT}
        required={required}
        className="peer sr-only"
        aria-label={ariaLabel ?? "Proof-of-status document"}
        aria-invalid={!!errors?.length}
        onChange={(e) => {
          const file = e.target.files?.[0];
          const found = file ? (proofDocProblem(file, missingLabel) ?? proofDocsTotalProblem([file.size, otherBytes])) : null;
          if (found) e.target.value = "";
          setProblem(found);
          setFileName(file && !found ? file.name : null);
          onBytesChange?.(file && !found ? file.size : 0);
        }}
      />
      <label
        htmlFor={name}
        className={`${buttonVariants({ variant: "outline" })} cursor-pointer peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50`}
      >
        {fileName ? "Choose a different file" : "Choose file"}
      </label>
      <p className="text-muted-foreground text-sm break-all">{fileName ?? "No file chosen"}</p>
      <FieldError errors={errors} />
    </div>
  );
}
