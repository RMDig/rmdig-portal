import type { Metadata } from "next";
import Link from "next/link";

import { pageMetadata } from "@/lib/seo";

import Terms20261208 from "../_versions/2026-12-08";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service, December 8, 2026 — rmdig / AvAI",
  description: "The rmdig / AvAI Terms of Service effective December 8, 2026.",
  path: "/terms/2026-12-08",
});

// The Terms of Service effective December 8, 2026, at its permanent URL.
export default function Terms20261208Page() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="mb-8 text-sm text-neutral-600 dark:text-neutral-300">
        This is the version effective December 8, 2026. The current terms are at{" "}
        <Link href="/terms" className="font-medium underline">
          rmdig.ai/terms
        </Link>
        .
      </p>
      <Terms20261208 />
    </article>
  );
}
