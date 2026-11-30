import type { Metadata } from "next";
import Link from "next/link";

import { DeletionRequestForm } from "./DeletionRequestForm";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Delete my data — rmdig / AvAI",
  description:
    "Request deletion of your personal data from AvAI and the rmdig portal (Colorado Privacy Act).",
  path: "/account/delete",
});

// The store-listing "how do I delete my data" URL and the Privacy Policy's
// CPA deletion path both point here. Public, no auth: app users and emergency
// contacts may have no portal account. Identity is proven by the email
// confirmation round-trip, not by a session.
export default function DeleteDataPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Delete my data</h1>

      <div className="mt-6 space-y-4 leading-7 text-neutral-700 dark:text-neutral-200">
        <p>
          Use this form to request deletion of the personal data associated with your email
          address — your AvAI account, your portal account (if you have one),
          check-out/check-in history, device heartbeat telemetry, and emergency-contact
          details held on our servers. This works whether or not you ever created a portal
          account.
        </p>
        <p>
          We&apos;ll email you a confirmation link first, to make sure the request really
          comes from you. Once you confirm, we&apos;ll complete the deletion and reply to
          you within 45 days, as the Colorado Privacy Act requires.
        </p>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Photos and capture details you recorded with AvAI live on your device, not on
          our servers — delete the app or its data to remove them. See the{" "}
          <Link href="/privacy" className="font-medium underline">
            Privacy Policy
          </Link>{" "}
          for the full picture of what we hold.
        </p>
      </div>

      {/* What survives a deletion, and for how long: the store deletion-page rule
          (AvApp doc 41 PB-13). Facts from docs/legal/portal-data-inventory.md, the
          /privacy retention table and AvServ's erasure drill; keep all three in step. */}
      <section className="mt-8 leading-7 text-neutral-700 dark:text-neutral-200">
        <h2 className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
          What we keep after a deletion
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-6">
          <li>
            <span className="font-medium">Text-message opt-outs:</span> if a phone number
            replied STOP, we keep the number and the fact that it opted out, with no time
            limit, so we never text it again.
          </li>
          <li>
            <span className="font-medium">A record that we handled your request:</span>{" "}
            your email address, when you asked and when we finished, and a note of what we
            removed. On our AvAI servers, a closed account record with no name or email
            address, a log of what was erased, and which search and rescue teams received
            which kinds of your data (not the data itself).
          </li>
          <li>
            <span className="font-medium">Search and rescue team records:</span> if you
            were a member of a team on the portal, the team&apos;s membership history keeps
            a copy of your email address as part of the team&apos;s records.
          </li>
          <li>
            <span className="font-medium">Encrypted backups:</span> deleted data can stay in
            our encrypted backups for up to 30 days, until they expire.
          </li>
        </ul>
      </section>

      <div className="mt-8 max-w-md">
        <DeletionRequestForm />
      </div>
    </article>
  );
}
