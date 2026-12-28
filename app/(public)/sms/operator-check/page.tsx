import type { Metadata } from "next";
import Link from "next/link";

import { LEGAL_ENTITY } from "@/lib/legal/compliance-copy";
import {
  OPERATOR_CHECK_CONSENT_FORM,
  OPERATOR_CHECK_EMAIL,
  OPERATOR_CHECK_PROGRAM_NAME,
  OPERATOR_CHECK_SAMPLES,
  OPERATOR_CHECK_SENDER_NUMBER,
} from "@/lib/legal/operator-check-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "AvAI operator check — SMS program details | RMDig",
  description:
    "Program details for the AvAI operator check: internal text messages to the company's owner and the named successors who agreed in writing to receive them.",
  path: "/sms/operator-check",
});

// Program-details page for the operator check's toll-free number (AvServ plan
// 42a §5; avserv-ops docs/a2p/switch-tfv-submission.md). The TFV's Terms URL
// points here: the site terms (/terms) are a versioned, signed user agreement
// and do not describe this internal program. Factual program disclosures only
// (CTIA program details), no binding language. Quoted messages render from
// lib/legal/operator-check-copy.ts. Public-copy discipline (doc 16 §6.2 scan)
// applies.
const blockquote =
  "rounded-md border-l-4 border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 p-3 text-sm";

export default function OperatorCheckProgramPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">The AvAI operator check</h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
        SMS program details. Operated by {LEGAL_ENTITY}. Sending number{" "}
        {OPERATOR_CHECK_SENDER_NUMBER}.
      </p>

      <div className="mt-8 space-y-10 leading-7 text-neutral-700 dark:text-neutral-200 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-neutral-900 dark:[&_h2]:text-neutral-50">
        <section className="space-y-4">
          <p>
            The {OPERATOR_CHECK_PROGRAM_NAME} is an internal business-continuity program.
            AvAI is a backcountry safety service run by one owner. The operator check
            regularly asks the owner to confirm they are OK. If the owner stops
            responding for several days, it asks the people the owner named as successors
            to try to reach them, so that someone can keep the safety service running or
            wind it down responsibly.
          </p>
          <p>
            This number never texts AvAI app users, their emergency contacts or the
            public. Safety alerts to emergency contacts are a separate program, described
            at{" "}
            <Link href="/sms" className="font-medium underline">
              rmdig.ai/sms
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>Who receives these messages</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>The owner of {LEGAL_ENTITY}, who operates the service.</li>
            <li>
              Up to three successors: people the owner asks in person to serve, who sign
              the written consent form below.
            </li>
          </ul>
          <p className="mt-3">
            No number is imported, bought or collected from a website. A successor&apos;s
            number is entered only after their signed form is received, and enrollment
            is confirmed with one test message:
          </p>
          <blockquote className={`mt-3 ${blockquote}`}>{OPERATOR_CHECK_SAMPLES.enrollmentTest}</blockquote>
        </section>

        <section>
          <h2>How consent is given</h2>
          <p className="mt-3">
            Every successor signs this form before any message is sent. The blank form
            is shown here; signed copies are kept by the company and never published.
          </p>
          <pre className={`mt-3 overflow-x-auto whitespace-pre-wrap font-mono ${blockquote}`}>
            {OPERATOR_CHECK_CONSENT_FORM}
          </pre>
        </section>

        <section>
          <h2>Message types &amp; frequency</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>The one-time enrollment test message (above).</li>
            <li>Check-in requests to the owner, which the owner answers with a code.</li>
            <li>Drill messages to successors, about once a year.</li>
            <li>
              Only if the owner has not responded for 5 days or more: requests to
              successors to try to reach the owner and, later, to open a sealed envelope
              of instructions.
            </li>
            <li>A stand-down message once the owner is back in touch.</li>
          </ul>
          <p className="mt-3">
            <strong>Message frequency is low and event-driven</strong>: a few messages a
            month, most of them to the owner. Message and data rates may apply. Messages
            are plain text and never contain links, marketing or promotional content.
          </p>
          <p className="mt-3">Example messages (the owner&apos;s name is replaced by an example):</p>
          <div className="mt-3 space-y-3">
            <blockquote className={blockquote}>{OPERATOR_CHECK_SAMPLES.operatorPing}</blockquote>
            <blockquote className={blockquote}>{OPERATOR_CHECK_SAMPLES.successorDay5}</blockquote>
            <blockquote className={blockquote}>{OPERATOR_CHECK_SAMPLES.successorDay7}</blockquote>
            <blockquote className={blockquote}>{OPERATOR_CHECK_SAMPLES.standDown}</blockquote>
          </div>
        </section>

        <section>
          <h2>STOP and HELP</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>
              <strong>STOP</strong>: reply STOP at any time to stop all text messages
              from this number. You can also ask the owner, or write to{" "}
              <a href={`mailto:${OPERATOR_CHECK_EMAIL}`} className="font-medium underline">
                {OPERATOR_CHECK_EMAIL}
              </a>
              , to be removed as a successor.
            </li>
            <li>
              <strong>HELP</strong>: reply HELP for help, or write to{" "}
              <a href={`mailto:${OPERATOR_CHECK_EMAIL}`} className="font-medium underline">
                {OPERATOR_CHECK_EMAIL}
              </a>
              .
            </li>
          </ul>
        </section>

        <section>
          <h2>Your information</h2>
          <p className="mt-3">
            For each successor we hold the name, mobile number and email address from
            the signed form. They are used only to send the operator check&apos;s
            messages and emails. No mobile information will be shared with third
            parties or affiliates for marketing or promotional purposes. Messages are
            delivered through Twilio (text) and Postmark (email), which process them on
            our behalf. See the{" "}
            <Link href="/privacy#operator-check" className="font-medium underline">
              privacy policy
            </Link>{" "}
            for the rest, and the{" "}
            <Link href="/terms" className="font-medium underline">
              terms of service
            </Link>{" "}
            for the site&apos;s terms.
          </p>
        </section>
      </div>
    </article>
  );
}
