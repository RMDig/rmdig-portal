import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { LEGAL_ENTITY, SUPPORT_EMAIL } from "@/lib/legal/compliance-copy";
import {
  CONTACT_PERMISSION_ATTESTATION,
  CONTACT_SMS_DISCLOSURE,
  DESIGNATION_NOTICE,
  HELP_REPLY,
  PROGRAM_MESSAGES,
  STOP_REPLY,
  YES_CONFIRMATION,
} from "@/lib/legal/sms-program-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "AvAI SMS program — how alerts and consent work | RMDig",
  description:
    "Opt-in evidence and program details for AvAI safety-alert text messages: how emergency-contact designation works, the exact messages sent, YES/STOP/HELP semantics, and message frequency.",
  path: "/sms",
});

// A2P 10DLC opt-in evidence page at a stable URL (carrier vetting + CTIA
// program-details reference), linked from the approved campaign. Quoted
// program messages must match the campaign as Twilio holds it (AvServ
// docs/a2p/approved-campaign-2026-07-28.md); the designation notice renders
// from lib/legal/sms-program-copy.ts so both places on this page stay
// verbatim. Public-copy discipline (doc 16 §6.2 scan) applies.
// The program's sending number (Twilio long code) — shown as the sender label
// in the conversation figure so carrier reviewers see the real number type.
const SMS_SENDER_NUMBER = "+1 (720) 780-9044";

export default function SmsProgramPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">The AvAI SMS program</h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
        AvAI backcountry safety alerts, operated by {LEGAL_ENTITY}.
      </p>

      <div className="mt-8 space-y-10 leading-7 text-neutral-700 dark:text-neutral-200 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-neutral-900 dark:[&_h2]:text-neutral-50">
        <section className="space-y-4">
          <p>
            AvAI sends text messages for exactly one purpose: <strong>safety</strong>. An
            AvAI user designates an emergency contact; if the user misses a safety
            check-in, requests help, or reports an accident, our servers text that
            contact. If the user turns on Incident Detection for an outing and their phone
            reports a possible accident (for example a hard impact followed by no movement,
            or the sustained tumbling of being caught in an avalanche) that they don&apos;t
            respond to, we text the contact automatically. A user can also
            choose to send their contact a short trip notice when heading out. We send no
            marketing or promotional messages — ever.
          </p>
        </section>

        <section>
          <h2>How someone ends up receiving our messages</h2>
          <p className="mt-3">
            Inside the AvAI app, a user adds a person as their emergency contact and, on
            that screen, must tick an unchecked box confirming they have that person&apos;s
            permission. Next to the box, the screen states what the contact will receive:
            &ldquo;{CONTACT_SMS_DISCLOSURE}&rdquo; The contact can&apos;t be saved until
            the box is ticked. Designation — the user&apos;s deliberate act plus this
            confirmation — is the consent basis for the program.
          </p>
          <figure className="mt-4 flex flex-col items-center">
            {/* A static screenshot of the AvApp Add Contact screen (fixture
                data), copied from AvApp docs/screenshots/
                add_contact_attestation.png as regenerated in AvApp #601
                (2026-12-17; AvServ account contract §3.8): the line without
                accident alerts, matching campaign CPJ5TC8. It shows
                CONTACT_SMS_DISCLOSURE word for word.
                Replace it with the owner's on-device capture of the store build
                when there is one, and whenever the line changes.
                Never an HTML checkbox here: a form-like mock is reviewed as a
                web opt-in form (Twilio 30925 lesson). */}
            <Image
              src="/research/designation-attestation.png"
              alt={`Screenshot of the AvAI Add contact screen: name and phone fields, an unticked checkbox labelled "${CONTACT_PERMISSION_ATTESTATION}", the disclosure "${CONTACT_SMS_DISCLOSURE}", and a Save contact button that stays disabled until the box is ticked.`}
              width={300}
              height={613}
              className="rounded-lg border border-neutral-200 dark:border-neutral-800"
            />
            <figcaption className="text-muted-foreground mt-2 text-xs">
              Screenshot of the in-app Add Contact screen, shown with the consent box
              unticked. Saving a contact requires ticking it. (Example data shown.)
            </figcaption>
          </figure>
          <p className="mt-3">
            The contact then receives a <strong>one-time designation notice</strong>{" "}
            before any alert can reach them:
          </p>
          <blockquote className="mt-3 rounded-md border-l-4 border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 p-4 text-sm">
            {DESIGNATION_NOTICE}
          </blockquote>
        </section>

        <section>
          <h2>What the conversation looks like</h2>
          <p className="mt-3">
            The same opt-in, from the contact&apos;s side of the phone. Replying YES is
            optional; when a contact does reply, they receive a short confirmation.
          </p>
          {/* Static illustration ONLY — never anything resembling a live form
              (30925 lesson). The designation notice is the filed sample 1;
              the YES confirmation is sent by AvServ's inbound webhook (plan
              22 §2 rider), not Twilio's auto-responder. */}
          <figure className="mt-4 flex flex-col items-center">
            <div className="w-full max-w-[340px] rounded-[2rem] border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
              <div className="border-b border-neutral-200 pb-2 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                AvAI &middot; {SMS_SENDER_NUMBER}
              </div>
              <div className="mt-3 flex flex-col gap-3 text-sm leading-6">
                <div className="mr-8 rounded-2xl rounded-tl-sm bg-neutral-100 p-3 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-100">
                  {DESIGNATION_NOTICE}
                </div>
                <div className="self-end rounded-2xl rounded-br-sm bg-blue-600 px-4 py-2 text-white">
                  YES
                </div>
                <div className="mr-8 rounded-2xl rounded-tl-sm bg-neutral-100 p-3 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-100">
                  {YES_CONFIRMATION}
                </div>
              </div>
            </div>
            <figcaption className="text-muted-foreground mt-2 text-xs">
              Example: the text conversation an emergency contact receives. (Example
              data shown.)
            </figcaption>
          </figure>
          <p className="mt-3 text-sm">
            Every message in the program is governed by the{" "}
            <Link href="/terms" className="font-medium underline">
              terms of service
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" className="font-medium underline">
              privacy policy
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>YES, STOP, and HELP</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>
              <strong>YES</strong> — an optional acknowledgment. Alerts flow by default
              once a contact is designated; no confirmation is required, because a safety
              alert that waits on a reply is not a safety alert. A contact who does
              reply YES receives the confirmation message shown in the conversation
              above.
            </li>
            <li>
              <strong>STOP</strong> — opts the number out of all AvAI messages, including
              real safety alerts. Honored immediately and retained permanently as a
              suppression record. The user who designated the contact is notified so they
              can arrange other coverage. The reply:
              <blockquote className="mt-2 rounded-md border-l-4 border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 p-3 text-sm">
                {STOP_REPLY}
              </blockquote>
            </li>
            <li>
              <strong>HELP</strong> — returns the program-details reply:
              <blockquote className="mt-2 rounded-md border-l-4 border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 p-3 text-sm">
                {HELP_REPLY}
              </blockquote>
            </li>
          </ul>
        </section>

        <section>
          <h2>Message types &amp; frequency</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>The one-time designation notice (above)</li>
            <li>An optional trip notice, when the user chooses to send one as they head out</li>
            <li>Missed check-in alerts, with the user&apos;s last-known location</li>
            <li>
              Automatic accident alerts, during an outing with Incident Detection on; these
              can be false alarms and say so
            </li>
            <li>Accident and Send Help alerts, when the user asks for help</li>
            <li>Follow-ups: all-clear, false-alarm, and duplicate-alert notices</li>
            <li>Clearly labelled TEST DRILL messages used to verify the system</li>
          </ul>
          <p className="mt-3">
            <strong>Frequency varies and is entirely event-driven</strong> — messages are
            triggered only by the designating user&apos;s safety activity. Message and
            data rates may apply. Emergency alerts intentionally omit the STOP footer to
            keep life-safety content unambiguous; STOP is honored from any message at any
            time. Delivery favors sending an alert twice over not at all, so occasional
            duplicates are possible by design.
          </p>
        </section>

        <section>
          <h2>The messages, word for word</h2>
          <p className="mt-3">
            Every message in the program, with example data (a user named John Doe). Times
            and locations vary with each event.
          </p>
          <dl className="mt-4 space-y-5">
            {PROGRAM_MESSAGES.map((m) => (
              <div key={m.label}>
                <dt className="font-medium text-neutral-900 dark:text-neutral-50">{m.label}</dt>
                <dd className="text-sm text-neutral-500 dark:text-neutral-400">{m.when}</dd>
                <dd className="mt-2 rounded-md border-l-4 border-neutral-300 bg-neutral-50 p-3 text-sm dark:border-neutral-700 dark:bg-neutral-900">
                  {m.text}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2>Your information &amp; the fine print</h2>
          <p className="mt-3">
            No mobile information is shared with third parties or affiliates for
            marketing or promotional purposes. What we hold about contacts and how to
            request deletion is covered in the{" "}
            <Link href="/privacy" className="font-medium underline">
              privacy policy
            </Link>{" "}
            (see &quot;Were you added as someone&apos;s emergency contact?&quot;), the
            program&apos;s contractual terms in the{" "}
            <Link href="/terms" className="font-medium underline">
              terms of service
            </Link>
            , and what to do when an alert arrives at{" "}
            <Link href="/alerts" className="font-medium underline">
              rmdig.ai/alerts
            </Link>
            . Questions:{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium underline">
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </section>
      </div>
    </article>
  );
}
