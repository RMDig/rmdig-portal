import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APPLICATION_DECLARATION, declarationField } from "@/lib/sar/application-declaration";

import { FieldError } from "./SarOrgFields";

// The applicant's role and declaration, on /sar/new and on resubmit (AvServ
// plan 81, Application Part 2). The wording comes from
// lib/sar/application-declaration.ts, which the server records word for word:
// never put declaration text here.
export function DeclarationFields({
  defaultRole,
  fieldErrors,
}: {
  defaultRole: string;
  fieldErrors?: Record<string, string[] | undefined>;
}) {
  const d = APPLICATION_DECLARATION;
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-medium">Your declaration</h2>
      <div className="space-y-2">
        <Label htmlFor="applicantRole">Your role in the organization</Label>
        <Input
          id="applicantRole"
          name="applicantRole"
          defaultValue={defaultRole}
          placeholder="e.g. team leader or patrol director"
          maxLength={200}
          aria-invalid={!!fieldErrors?.applicantRole}
        />
        <FieldError errors={fieldErrors?.applicantRole} />
      </div>
      <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
        {d.notice}
      </div>
      <input type="hidden" name="declarationVersion" value={d.version} />
      {d.statements.map((statement, i) => {
        const name = declarationField(i);
        return (
          <div key={name} className="space-y-1">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name={name} className="mt-0.5" aria-invalid={!!fieldErrors?.[name]} />
              <span>{statement}</span>
            </label>
            <FieldError errors={fieldErrors?.[name]} />
          </div>
        );
      })}
      <p className="text-muted-foreground text-xs">
        We keep a record of your declaration: who ticked it, when, and the wording above.
      </p>
    </section>
  );
}
