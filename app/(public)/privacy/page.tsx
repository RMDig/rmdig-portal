import type { Metadata } from "next";
import Link from "next/link";

import DraftBanner from "@/components/legal/DraftBanner";
import LawyerPlaceholder from "@/components/legal/LawyerPlaceholder";
import { LEGAL_ENTITY, SUPPORT_EMAIL } from "@/lib/legal/compliance-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Privacy Policy — rmdig / AvAI",
  description:
    "How Rocky Mountain Digerati LLC collects, uses, and deletes personal data in the AvAI app and the rmdig portal.",
  path: "/privacy",
});

// The App Store Connect / Play Console privacy-policy URL points here, so this
// page must stay public (no auth) at a stable path, and its factual claims
// must MIRROR the app's declarations — ios/Runner/PrivacyInfo.xcprivacy and
// the Play Data Safety form (AvApp doc 02 P0-10/P0-11, doc 22 §3.5). If a
// data practice changes in the app, change it here in the same release.
export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">Last updated: December 27, 2026</p>

      <div className="mt-8">
        <DraftBanner />
      </div>

      <div className="space-y-10 leading-7 text-neutral-700 dark:text-neutral-200 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-neutral-900 dark:[&_h2]:text-neutral-50 [&_h3]:font-semibold [&_h3]:text-neutral-900 dark:[&_h3]:text-neutral-50">
        <section>
          <h2>Who we are</h2>
          <p className="mt-3">
            {LEGAL_ENTITY}{" "}
            (&quot;rmdig&quot;, &quot;we&quot;) is a Colorado company. We
            operate the AvAI™ mobile app (a beta safety companion for backcountry travel),
            this website and web portal at rmdig.ai, and the self-hosted server
            infrastructure (&quot;AvServ&quot;) that powers AvAI&apos;s check-out/check-in
            safety feature. This policy covers all of them.
          </p>
        </section>

        <section>
          <h2>What we collect and why</h2>

          <h3 className="mt-5">Location (precise and coarse)</h3>
          <p className="mt-2">
            When you use AvAI&apos;s check-out/check-in feature, the app collects your
            device&apos;s precise and coarse location, linked to your account, and sends it
            to AvServ — servers we run ourselves. It is used for one purpose: app
            functionality. Concretely, that means keeping your last-known location current
            while a check-out is armed, and sending that location to your emergency contact
            if you don&apos;t check in on time. While you&apos;re checked out, your phone
            sends its location to AvAI, up to every 15 minutes. While the phone is locked,
            iOS and Android decide when, sometimes an hour or more apart. With power saver
            on, it&apos;s up to once an hour. If you have allowed location access, a precise location also goes with your check-out
            and any Send&nbsp;Help. Photos
            you capture may also embed the capture location in their metadata; at this
            stage of the beta those stay on your device (see below).
          </p>
          <p className="mt-2">
            Maps in the app and on this website load their map images (tiles) from
            MapTiler, our map provider. Each tile request carries the tile&apos;s
            coordinates, which show roughly what area is on screen, and, like any web
            request, your device&apos;s IP address. The app sends no account or device ID
            with them.
          </p>
          <p className="mt-2">
            We do not use your location for advertising, profiling, or tracking, and we do
            not sell it. Precise geolocation is sensitive data under the Colorado Privacy
            Act; AvAI collects it only after you grant the operating-system location
            permission, and the app explains the safety purpose at the point of the
            permission prompt.
          </p>

          <h3 className="mt-5">Photos</h3>
          <p className="mt-2">
            AvAI lets you capture snowpack profile and core photos in the field. At this
            stage of the beta, these photos are collected on and stay on your device — they
            are not uploaded to our servers or shared with anyone. A future, separately
            announced version will offer an opt-in way to contribute captures to a public
            research dataset; if that launches, it will require your explicit per-session
            consent in the app and this policy will be updated first.
          </p>

          <h3 className="mt-5">Emergency contact details</h3>
          <p className="mt-2">
            To run the check-out/check-in feature you give AvAI the name and contact
            details (a mobile phone number, required because alerts go by text) of the
            emergency contact you choose. We store these on AvServ and use them for exactly one
            thing: delivering your overdue and all-clear alerts. If you name someone as
            your emergency contact, please tell them — we hold their contact details on
            your instruction.
          </p>

          <h3 className="mt-5">Account data</h3>
          <p className="mt-2">
            Your AvAI account, set up in the app, holds your legal name, your display
            name and your email address, kept on AvServ.
          </p>
          <p className="mt-2">
            When you accept the AvAI user agreement, AvServ keeps a record of that
            acceptance as evidence that you agreed: the version you accepted and when, how
            you gave your assent, your legal name, display name and email, and the
            device, IP address, user agent, app version, platform (iOS or Android) and
            language it came from. Each acceptance is a new record; earlier ones are not
            changed.
          </p>
          <p className="mt-2">
            When you create a portal account, you confirm that you are 18 or older, and we
            record when you did.
          </p>
          <p className="mt-2">
            A portal account includes your email address, a display name, and — for
            password sign-in — a salted hash of your password (never the password itself).
            If you sign in with Google, we receive your name, email, and profile image from
            Google. If you enable two-factor authentication, the TOTP secret is stored
            encrypted. Devices you link to your account are recorded so the safety features
            know which device is yours.
          </p>

          <h3 className="mt-5">Sign-in and account security records</h3>
          <p className="mt-2">
            To let you see where you&apos;re signed in and sign out a browser you don&apos;t
            recognise, we keep a record of each signed-in browser: the browser and device type
            it reports (for example &quot;Safari on iPhone&quot;), when it signed in, and when it
            was last active. We don&apos;t record its IP address. If you add a passkey, we keep
            its public key, the name you gave it, and when it was added and last used; the
            private key and any fingerprint or face check stay on your device.
          </p>
          <p className="mt-2">
            We also keep a log of security changes to your account (password and two-factor
            changes, passkeys added or removed, browsers signed out, sign-outs requested for a
            phone, and changes made on your phones such as a phone linked or a contact added or
            removed). The log says what happened, when, and on which device, and it may not
            capture every change. It doesn&apos;t name your contacts or record locations. You can
            see it in Settings → Security.
          </p>
          <p className="mt-2">
            Security notices by email are off unless you turn them on. If you do, we email your
            account address when a security change happens, saying only that something changed
            and when, and we keep a note of how far we&apos;ve read each server&apos;s log so we
            don&apos;t repeat a notice. Turning notices off deletes that note.
          </p>
          <p className="mt-2">
            If you register a search &amp; rescue organization or an advertiser account,
            we collect a contact name, contact email, and a contact phone number that we
            verify by one-time code. The phone number is kept as the organization&apos;s
            operational contact — we use it to reach you during application review and
            for account matters, never for marketing.
          </p>

          <h3 className="mt-5">Volunteer sign-ups</h3>
          <p className="mt-2">
            If you sign up to help collect snowpack data, we receive your name, email address,
            phone number (if you give one), city and state, your answers about your
            backcountry and data experience, and your confirmation that you are 18 or older.
            The portal does not store them: they are emailed
            to our staff, and we use them only to organize data collection and to contact you
            about it.
          </p>

          <h3 className="mt-5">Safety and telemetry records</h3>
          <p className="mt-2">
            AvServ keeps your check-out/check-in history (times, statuses, and the alerts
            it dispatched) and device heartbeat telemetry (the reports your phone sends
            while you&apos;re checked out, described above). These exist so the watchdog can work and so we can
            audit that an alert really fired.
          </p>
          <p className="mt-2">
            On iPhone, the lock-screen countdown during a check-out uses Apple&apos;s push
            notification service. For it, the app sends AvServ the countdown&apos;s push
            tokens and your phone&apos;s time zone (for example America/Denver), so a
            countdown our servers start shows your local times. Apple delivers those
            notifications.
          </p>

          <h3 className="mt-5">Problem reports</h3>
          <p className="mt-2">
            If something in the app doesn&apos;t work as expected, you can send us a
            problem report from Settings → Privacy → Report a problem. We receive one only
            when you send it. Before it&apos;s sent, the app shows you everything in it.
          </p>
          <p className="mt-2">
            <em>What it contains:</em> your own description of the problem; a record of
            how the app&apos;s safety features behaved on your phone over the previous 7
            days (for example, which reminders were scheduled and shown, the steps of your
            check-outs and check-ins, messages waiting to be sent and how our servers
            answered, background activity and app errors); and your phone&apos;s make,
            model, operating system version, language and clock setting, with its
            notification, battery, background and location settings. It never contains
            your location, your contacts&apos; names or phone numbers, your notes, or your
            App Lock PIN. Identifiers in it are replaced with stand-ins.
          </p>
          <p className="mt-2">
            <em>Anonymous or with your account:</em> you choose each time. An anonymous
            report goes to RMDig support with no name, account or device ID. Reports from
            one phone can overlap, so support could tell two came from the same phone, even
            if one was sent with your account. A report sent with your
            account also contains your phone&apos;s AvAI device identifier, your display
            name, and a map from the report&apos;s stand-ins to the real identifiers, so we
            can match it to our servers&apos; records.
          </p>
          <p className="mt-2">
            <em>How it&apos;s handled:</em> the report is encrypted on your phone so that
            only RMDig support can read it, then delivered through Sentry, our
            error-reporting service provider, which stores it but cannot read it. We use
            it only to diagnose and fix the problem you reported. We delete each report
            once the problem is resolved, and never keep one longer than 30 days. To have
            a report deleted sooner, email support@rmdig.ai with its report number.
            Sending a report is never required to get support.
          </p>
        </section>

        <section>
          <h2>No tracking, no ads, no sale of data</h2>
          <p className="mt-3">
            AvAI does not track you across other companies&apos; apps or websites and sends
            no data to advertising or data-broker networks. The iOS privacy manifest
            declares tracking: none, with an empty tracking-domain list, and every data
            type it declares (listed under &quot;Apple privacy-manifest disclosures&quot;
            below) is marked &quot;not used for tracking.&quot; We do not sell personal data.
          </p>
        </section>

        <section>
          <h2>Who your data is shared with</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6">
            <li>
              <span className="font-medium text-neutral-900 dark:text-neutral-50">Your emergency contact</span> —
              if an overdue alert fires, they receive your name, the alert, and your
              last-known location. That is the product working as described.
            </li>
            <li>
              <span className="font-medium text-neutral-900 dark:text-neutral-50">AvServ</span> — our own
              self-hosted servers. First-party infrastructure, not a third party.
            </li>
            <li>
              <span className="font-medium text-neutral-900 dark:text-neutral-50">Service providers</span> — we
              use Vercel (web hosting), Neon (database), Resend (transactional email),
              Postmark (email from the AvAI servers), Twilio (SMS alert delivery), Sentry
              (error reporting), Cloudflare (DNS/network), MapTiler (map tiles), and
              Apple (push notification delivery to iPhones) to run the service. They process data on our behalf and are not
              permitted to use it for their own purposes.
            </li>
            <li>
              <span className="font-medium text-neutral-900 dark:text-neutral-50">Legal requirements</span> — we
              may disclose data if required by law.{" "}
            </li>
          </ul>
          <p className="mt-3">No one else. There is no advertising or analytics sharing.</p>
        </section>

        <section>
          <h2>Were you added as someone&apos;s emergency contact?</h2>
          <p className="mt-3">
            If an AvAI user designated you as their emergency contact, we hold personal
            data about you even though you never signed up: your name and the phone
            number the user provided, plus the state
            of our messaging relationship with you — whether your introductory notice was
            sent and whether you have opted out. We use this data for exactly two things:
            a one-time notice message telling you that you were designated, and the safety
            alerts themselves (overdue, Send&nbsp;Help, and all-clear messages).
          </p>
          <p className="mt-3">
            You have the same rights as any data subject: reply{" "}
            <span className="font-medium text-neutral-900 dark:text-neutral-50">STOP</span>{" "}
            to end text messages from AvAI or{" "}
            <span className="font-medium text-neutral-900 dark:text-neutral-50">HELP</span>{" "}
            for assistance, and you can{" "}
            <Link href="/account/delete" className="font-medium underline">
              request deletion of your data
            </Link>{" "}
            or email {SUPPORT_EMAIL} — no account needed. See{" "}
            <Link href="/alerts" className="font-medium underline">
              what an AvAI alert means
            </Link>{" "}
            for what to do when one arrives, including the safety consequence of opting
            out.
          </p>
        </section>

        <section>
          <h2>Text messages (SMS)</h2>
          <p className="mt-3">
            AvAI&apos;s safety alerts are delivered by SMS to the emergency contact an
            AvAI user designates. Messages are sent by our own servers through
            Twilio, our SMS delivery provider, and are strictly event-driven: an overdue
            alert, a Send&nbsp;Help alert, or the all-clear that follows. We send no
            marketing or promotional texts, and message frequency depends entirely on the
            user&apos;s safety activity. Message and data rates may apply. Full program details, including the exact
            message texts, are published at{" "}
            <Link href="/sms" className="font-medium underline">
              rmdig.ai/sms
            </Link>
            .
          </p>
          <p className="mt-3">
            If you receive these messages, it is because an AvAI user listed your phone
            number as their emergency contact; alerts identify the user who named you. We
            ask users to get their contact&apos;s permission first. Reply{" "}
            <span className="font-medium text-neutral-900 dark:text-neutral-50">STOP</span>{" "}
            to opt out of further text messages or{" "}
            <span className="font-medium text-neutral-900 dark:text-neutral-50">HELP</span>{" "}
            (or email {SUPPORT_EMAIL}) for assistance. Be aware of what opting out means
            here: if you text STOP, AvAI&apos;s text messages to your number end, for every
            user who named it, including real overdue and Send&nbsp;Help alerts. If we hold
            your email address, we will try to continue alerts for a trip already under way
            by email; if we don&apos;t, nothing reaches you. Tell the user who named you so
            they can choose a different emergency contact.
          </p>
          <p className="mt-3">
            No mobile information will be shared with third parties or affiliates for
            marketing or promotional purposes. Phone numbers and message-consent
            information are used only to deliver the safety messages described above.
          </p>
        </section>

        <section id="operator-check">
          <h2>The operator check (owner and successors)</h2>
          <p className="mt-3">
            Separately from the safety alerts above, we run an internal program, the AvAI
            operator check. It texts and emails the company&apos;s owner to confirm they
            are OK, and, only if the owner stops responding for several days, the people
            the owner has named as successors, so that someone can keep the service
            running or wind it down responsibly. It never contacts app users, their
            emergency contacts or the public, and it is sent from its own toll-free
            number. Program details and the consent form are published at{" "}
            <Link href="/sms/operator-check" className="font-medium underline">
              rmdig.ai/sms/operator-check
            </Link>
            .
          </p>
          <p className="mt-3">
            For each successor we hold the name, mobile number and email address they
            give on a signed written consent form, and a record of the messages sent and
            the replies received. We use them only to run the operator check. They are
            delivered through Twilio and Postmark, which process them on our behalf. No
            mobile information will be shared with third parties or affiliates for
            marketing or promotional purposes. A successor can reply{" "}
            <span className="font-medium text-neutral-900 dark:text-neutral-50">STOP</span>{" "}
            to end text messages, or ask the owner or write to ops@rmdig.ai to be removed.
          </p>
        </section>

        <section>
          <h2>How long we keep data</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-300 dark:border-neutral-700 text-left text-neutral-900 dark:text-neutral-50">
                  <th className="py-2 pr-4 font-semibold">Data</th>
                  <th className="py-2 font-semibold">Retention</th>
                </tr>
              </thead>
              <tbody className="[&_td]:py-2 [&_td]:pr-4 [&_tr]:border-b [&_tr]:border-neutral-200 dark:[&_tr]:border-neutral-800">
                <tr>
                  <td>Photos you capture</td>
                  <td>On your device only — you control them; deleting the app removes them</td>
                </tr>
                <tr>
                  <td>Check-out/check-in history</td>
                  <td>About 90 days, then deleted; deletable earlier on request</td>
                </tr>
                <tr>
                  <td>Device heartbeat telemetry</td>
                  <td>7 days, then reduced to aggregate statistics</td>
                </tr>
                <tr>
                  <td>Capture metadata (time, location, notes)</td>
                  <td>On your device only, with the photos it describes</td>
                </tr>
                <tr>
                  <td>Emergency contact details</td>
                  <td>Until you change them or delete your account</td>
                </tr>
                <tr>
                  <td>Account data</td>
                  <td>While your account is active, plus up to 30 days after deletion completes</td>
                </tr>
                <tr>
                  <td>Signed-in browser records</td>
                  <td>Until you sign that browser out, or 30 days after it was last used</td>
                </tr>
                <tr>
                  <td>Passkeys</td>
                  <td>Until you remove them, turn two-factor off, or delete your account</td>
                </tr>
                <tr>
                  <td>Security change log</td>
                  <td>
                    Kept by this website: until you delete your account. Kept on AvServ, including
                    a phone sign-out requested here: for a period set in the legal review below,
                    and longer while a check-out or Send Help is open
                  </td>
                </tr>
                <tr>
                  <td>Problem reports</td>
                  <td>Until the problem is resolved, and never longer than 30 days</td>
                </tr>
                <tr>
                  <td>Volunteer sign-ups</td>
                  <td>In our staff email until you ask us to delete them</td>
                </tr>
                <tr>
                  <td>Encrypted database backups</td>
                  <td>
                    30 days, then deleted. Data removed by a deletion request ages out
                    of backups on the same schedule.
                  </td>
                </tr>
                <tr>
                  <td>SMS opt-out records</td>
                  <td>
                    Retained indefinitely as a suppression list — deleting an opt-out
                    record would cause us to contact someone who told us to stop. This
                    compliance-basis retention survives other deletion requests; it holds
                    only the phone number and the opt-out fact.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
            These windows are our operating practice while the service is in beta; final
            retention terms are part of the legal review noted at the top of this page.
          </p>
          <LawyerPlaceholder>
            Retention of the security change log (portal and AvServ; AvServ proposes 400 days,
            held while a check-out or Send Help is open) and what an account deletion does to
            it (current practice: deleted with the account). Counsel to set (privacy doc 17).
          </LawyerPlaceholder>
        </section>

        <section>
          <h2>Your rights (Colorado Privacy Act)</h2>
          <p className="mt-3">
            If you are a Colorado resident, you have the right to access, correct, and
            delete the personal data we hold about you, to obtain a portable copy, and to
            opt out of targeted advertising, sale, and certain profiling — none of which we
            do in the first place. Precise geolocation is sensitive data under the CPA, and
            we collect it only with the consent described above.
          </p>
          <p className="mt-3">
            To delete your data,{" "}
            <Link href="/account/delete" className="font-medium underline">
              submit a deletion request
            </Link>{" "}
            — it works whether or not you have a portal account. For access or correction
            requests, email{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium underline">
              {SUPPORT_EMAIL}
            </a>
            . We respond within 45 days.
          </p>
          <LawyerPlaceholder>
            CPA appeal-process language: how a user appeals a refused request, and the
            Colorado Attorney General contact reference. Counsel to supply.
          </LawyerPlaceholder>
        </section>

        <section>
          <h2>Apple privacy-manifest disclosures</h2>
          <p className="mt-3">
            For transparency, the iOS app&apos;s privacy manifest declares the data the app
            sends, each used for app functionality only and not used for tracking. Linked to
            your account: your name and email address; the emergency contacts you enter;
            precise and coarse location; a device ID the app generates (not Apple&apos;s
            advertising or vendor identifier); other content you enter (return times and the
            Send Help note); other diagnostic data (your phone&apos;s state during a check-out,
            and what a problem report contains); and customer support data (your problem
            reports). Not linked to you: crash data. Photos are not declared because they
            stay on your phone. The manifest also declares the app&apos;s use of four
            &quot;required-reason&quot; system APIs, in each case for ordinary app
            operation rather than fingerprinting: user preferences storage (CA92.1), file
            timestamps (C617.1), free disk space (E174.1), and system boot time (35F9.1).
          </p>
        </section>

        <section>
          <h2>Security</h2>
          <p className="mt-3">
            Data moves between the app, this site, and our servers over encrypted
            connections (TLS). Passwords are stored only as salted hashes, two-factor
            secrets are stored encrypted, and recovery and reset tokens are stored only as
            one-way hashes. No system is immune to compromise; if a breach affects your
            data, we will notify you as the law requires.
          </p>
        </section>

        <section>
          <h2>Children</h2>
          {/* Counsel's wording, verbatim from the HNDM v10.26.26 Privacy Policy draft
              (unchanged in rmdig v5). Under 18 covers the earlier under-13 statement. */}
          <p className="mt-3">
            AvAI and the rmdig portal are not directed to nor offered to children and young
            people under the age of 18, and we do not knowingly collect their data. Our
            customers are required to represent to us that they are 18 years of age or
            older, and we rely on the accuracy and truthfulness of the information you
            provide to us about your age.
          </p>
          <LawyerPlaceholder>
            Final children&apos;s-privacy clause (COPPA scope, minimum-age term consistent
            with the Terms of Service). Counsel to supply.
          </LawyerPlaceholder>
        </section>

        <section>
          <h2>Changes to this policy</h2>
          <p className="mt-3">
            We will post any changes on this page and update the date at the top. For
            material changes — like the future dataset-contribution feature — we will also
            notify you in the app before the change takes effect.
          </p>
        </section>

        <section>
          <h2>Contact</h2>
          <p className="mt-3">
            {LEGAL_ENTITY}
            <br />
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium underline">
              {SUPPORT_EMAIL}
            </a>
          </p>
          <LawyerPlaceholder>
            Registered mailing address for privacy correspondence. Operator/counsel to
            supply.
          </LawyerPlaceholder>
        </section>
      </div>
    </article>
  );
}
