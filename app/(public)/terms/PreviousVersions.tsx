import Link from "next/link";

import { TERMS_VERSIONS } from "./_versions";

// The "Previous versions" list under the current Terms of Service.
export default function PreviousVersions() {
  return (
    <section className="mt-12 border-t border-neutral-200 pt-6 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-300">
      <h2 className="font-semibold text-neutral-900 dark:text-neutral-50">Previous versions</h2>
      <ul className="mt-2 space-y-1">
        {TERMS_VERSIONS.slice(1).map((v, i) => (
          <li key={v.date}>
            <Link href={`/terms/${v.date}`} className="underline">
              {v.label}
            </Link>{" "}
            (in force until {TERMS_VERSIONS[i]?.label})
          </li>
        ))}
      </ul>
    </section>
  );
}
