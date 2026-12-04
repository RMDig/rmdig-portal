import type { Metadata } from "next";
import Link from "next/link";

import { pageMetadata } from "@/lib/seo";

import Terms20261116 from "../_versions/2026-11-16";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service, November 16, 2026 (superseded) — rmdig / AvAI",
  description: "The rmdig / AvAI Terms of Service of November 16, 2026, superseded December 8, 2026.",
  path: "/terms/2026-11-16",
});

// The Terms of Service of November 16, 2026, kept as the record of the terms
// in force until December 8, 2026.
export default function Terms20261116Page() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <div className="mb-8 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        <p className="font-semibold">Superseded</p>
        <p className="mt-1">
          These terms were in force from November 16, 2026 until December 8, 2026. They are
          kept here as a record. The current terms are at{" "}
          <Link href="/terms" className="font-medium underline">
            rmdig.ai/terms
          </Link>
          .
        </p>
      </div>
      <Terms20261116 />
    </article>
  );
}
