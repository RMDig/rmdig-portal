import type { Metadata } from "next";

import { pageMetadata } from "@/lib/seo";

import Terms20261208 from "./_versions/2026-12-08";
import PreviousVersions from "./PreviousVersions";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service — rmdig / AvAI",
  description:
    "Terms of Service for the AvAI app and the rmdig portal, operated by Rocky Mountain Digerati LLC.",
  path: "/terms",
});

// Public, no-auth, stable URL: the app's Settings links, the store listings and
// the approved A2P campaign (CPJ5TC8) cite it. It shows the current version,
// which is also served at its dated URL, and links to the earlier ones.
export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <Terms20261208 />
      <PreviousVersions />
    </article>
  );
}
