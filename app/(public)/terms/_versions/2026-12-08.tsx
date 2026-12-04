import Link from "next/link";

// Counsel's final Terms of Service (HNDM, reply of 2026-12-04, with the owner's
// approved edits listed in the 2026-12-08 hand-off), effective December 8, 2026.
// Word for word: change nothing here. A later change is a new dated version,
// and tests/unit/terms-versions.test.ts pins this file's hash.
// §3 is the SMS section the approved A2P campaign cites; keep it intact.
export default function Terms20261208() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">RMDig Terms of Service</h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">Effective date: December 8, 2026</p>

      <div className="mt-8 space-y-10 leading-7 text-neutral-700 dark:text-neutral-200 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-neutral-900 dark:[&_h2]:text-neutral-50 [&_p+p]:mt-3">
        <section>
          <h2>1. Agreement</h2>
          <p className="mt-3">
            Rocky Mountain Digerati LLC, a Colorado limited liability company (&quot;rmdig&quot;,
            &quot;we&quot; or &quot;our&quot;) operates our website to provide online information
            about our company and about the products, services, information and opportunities
            we offer (the &quot;Services&quot;) to you (&quot;you&quot; or variations thereof),
            either in your capacity as a customer, potential customer or as a user of our
            Services. Our Services include and govern your use of the AvAI™ mobile app and the
            rmdig web portal.
          </p>
          <p>
            By accessing, viewing or using our website, our mobile applications, or other
            online platforms or Services we offer, you agree to be bound by and have accepted
            each of the terms, covenants, conditions and provisions set forth herein
            (&quot;Terms of Service&quot;). These Terms of Service include our Privacy Policy and
            may include additional terms and conditions applicable to certain Services that
            are indicated directly with becoming authorized to use that Service. These Terms of
            Service comprise the &quot;Agreement&quot; regarding your use. You agree that these
            Terms of Service are the equivalent of a signed, written contract between us.
          </p>
          <p>
            PLEASE READ THESE TERMS OF SERVICE CAREFULLY, AS THEY CONTAIN LEGAL RIGHTS AND
            OBLIGATIONS BETWEEN US.
          </p>
          <p>
            PLEASE NOTE THAT OUR SERVICES ARE MADE AVAILABLE TO OUR CUSTOMERS, WHO MUST AFFIRM
            TO US THAT THEY ARE AT LEAST 18 YEARS OF AGE OR OLDER.
          </p>
        </section>

        <section>
          <h2>2. What AvAI is — and is not</h2>
          <p className="mt-3">
            Our primary product is the AvAI™ safety companion app, under which you schedule a
            check-out before you embark on a backcountry trip, and if you don&apos;t check in by
            the time you designate, our servers alert your emergency contact with your
            last-known location. Use of our AvAI safety companion app requires the mobile
            device you are using to check out for a trip and to check back in upon returning
            from a trip to have a usable cell or internet signal.
          </p>
          <p>
            AvAI is currently in beta form, meaning it is still being developed, improved and
            completed and your use of the app will help determine how the product will be
            improved and enhanced. Do not rely on the AvAI app as your only safety system. The
            check-out/check-in feature is being tested for reliability — you should also bring
            a satellite communicator or radio for any backcountry trip.
          </p>
          <p>
            AvAI is operated by a small team of personnel and may have power or systems outages
            of hours or days. It is not an emergency service, does not contact 911 or rescue
            services on your behalf, and must not be your only safety system. Carry a second
            safety plan — partner check-ins, a satellite messenger, a filed trip plan, formal
            training.
          </p>
          <p>
            Alert delivery is designed for safety, not tidiness: once you designate an emergency
            contact, alerts flow to them by default — no confirmation from the contact is
            required first — and the delivery design favors sending an alert twice over risking
            not sending it at all, so your contact may occasionally receive duplicate messages.
            A contact who opts out (for example by replying STOP to a text) stops receiving
            your alerts, and you are told so you can designate a different emergency contact.
          </p>
          <p>
            It is important that you keep your credentials secure and your emergency-contact
            details accurate — the alert path is only as good as the contact information you
            give it. By designating an emergency contact you confirm that you have that
            person&apos;s permission to share their name and contact details with us and to have
            them receive messages about you (this mirrors the disclosure shown in the app when
            you designate them). Tell your contact what an AvAI alert means —{" "}
            <Link href="/alerts" className="font-medium underline">
              this page explains it
            </Link>
            .
          </p>
        </section>

        <section>
          <h2>3. Text messages (SMS)</h2>
          <p className="mt-3">
            The &quot;AvAI backcountry safety alerts&quot; SMS program, operated by Rocky Mountain
            Digerati LLC, delivers the safety messages described in these terms. Consent
            operates by designation: when a user names an emergency contact (and confirms they
            have that person&apos;s permission — see §2), the contact receives a one-time notice
            message, and safety alerts flow by default with no further confirmation required.
          </p>
          <p>
            The program sends: the one-time designation notice; optional trip notices the user
            chooses to send when heading out; missed check-in alerts; Send Help alerts and
            alerts when the user reports an accident; automatic accident alerts during an
            outing with Incident Detection on; all-clear, false-alarm, and duplicate-alert
            follow-ups; clearly labelled TEST DRILL messages; and replies to YES, HELP, and
            STOP. No marketing messages are sent.
          </p>
          <p>
            Message frequency varies and is event-driven only; message and data rates may
            apply. Recipients can reply STOP at any time to end all messages — including safety
            alerts, in which case the designating user is notified — and HELP for program
            information. Delivery is designed at-least-once: duplicate alerts are possible by
            design. Carriers are not liable for delayed or undelivered messages. Support:
            support@rmdig.ai. Full program details, including the exact message texts:{" "}
            <Link href="/sms" className="font-medium underline">
              rmdig.ai/sms
            </Link>
            .
          </p>
          <p>
            You are responsible for all Internet access charges. Please check with your
            Internet provider for information on possible Internet data usage charges in
            connection with utilizing our Services.
          </p>
        </section>

        <section>
          <h2>4. Your profile, account and responsibilities</h2>
          <p className="mt-3">
            In order to use our Services, you will be required to provide us certain
            information and to read and agree to the terms of our User Agreement. By using our
            Services, you represent and warrant that you are at least 18 years of age with full
            legal capacity and authority to enter into these Terms of Service.
          </p>
          <p>
            When you satisfy the initial conditions to use the AvAI mobile application, our
            system creates a user profile for you, and you may also elect to create an account.
            As part of that process, you may be required to provide us certain identifying
            information, including non-public personal information (&quot;Account
            Information&quot;). You agree to provide us true, accurate, current and complete
            information about yourself, including, as applicable and without limitation, your
            full legal name, address, email address, and phone number. You are responsible for
            the accuracy of the information you provide to us. If you establish an account, to
            maintain control over the account and prevent anyone from accessing the account, you
            should not reveal your password or details of any payment method associated to the
            account to anyone. We agree to treat with care your Account Information that you
            entrust to us, in accordance with our Privacy Policy. You may not transfer your
            account to anyone else without our prior written consent.
          </p>
          <p>
            You are solely responsible for all activity that occurs under your user profile or
            account including without limitation all transactions initiated, messages posted,
            statements made, or acts or omissions that occur through use of your account or our
            Services, in each case, including fraudulent activity. You agree that we are not
            responsible for any damage or interruptions caused by any computer viruses, spyware,
            or other malware that may affect your computer or mobile device, or any phishing,
            spoofing or other attack or otherwise.
          </p>
          <p>
            We may terminate your account and refuse to provide Services to you if you do not
            comply with these Terms of Service or if you violate or breach any other obligations
            and requirements of our customers to use the AvAI app, which termination may occur
            with or without prior notice.
          </p>
        </section>

        <section>
          <h2>5. License</h2>
          <p className="mt-3">
            Upon creating an account or utilizing our Services, we grant you a non-exclusive,
            non-transferable, limited license (&quot;Limited License&quot;) to use the Services
            during the Term, in the manner that we designate and approve, so long as you comply
            with these Terms of Service. This Limited License does not include the right to, and
            you agree not to, display, distribute, license, sublicense, rent, perform, publish,
            reproduce, duplicate, copy, create derivative works from, modify, sell, resell,
            exploit, transfer or upload for any commercial purposes, all or any portion of our
            Website, our Services, or the AvAI app. The Limited License may be revoked or
            suspended for violation of these Terms of Service, and may be terminated in our
            discretion for reasons including failure to utilize our Services for an extended
            period of time, for misuse of our Services, or if we phase out or no longer offer a
            particular Service.
          </p>
          <p>
            Though you are granted the Limited License above to use our Services upon becoming
            a customer and for those Services for which you have ordered and complied with the
            requirements for use, all content in our AvAI app is our intellectual property,
            protected by law, including, but not limited to, United States copyright and
            trademark laws, among others. Unlawful copying or use of our intellectual property
            and intellectual property rights we own or license will be considered infringement.
          </p>
        </section>

        <section>
          <h2>6. Your content</h2>
          <p className="mt-3">
            Photos you capture with AvAI stay on your device at this stage of the beta. A future
            dataset-contribution feature, if launched, will have its own explicit consent flow
            and terms.
          </p>
        </section>

        <section>
          <h2>7. Privacy</h2>
          <p className="mt-3">
            How we handle your data is described in our{" "}
            <Link href="/privacy" className="font-medium underline">
              Privacy Policy
            </Link>
            , including how to request deletion of your data. Please see our Privacy Policy
            located in a link at the bottom of our Website.
          </p>
        </section>

        <section>
          <h2>8. Assumption of Risk</h2>
          <p className="mt-3">
            You acknowledge there are inherent risks which are known, unknown, foreseen and
            unforeseen, and injuries and death may occur, when participating in activities that
            include or involve, among others, backcountry trips. Use of the AvAI app may provide
            assistance to you by notifying your designated emergency contact if you do not check
            in from a backcountry trip by the time that you designate. You should make a plan
            with your designated emergency contact as to what next steps they can take to assist
            you upon receiving our notice.
          </p>
          <p>
            YOU ASSUME ALL RISKS TO THE EXTENT OF YOUR INJURY, DEATH OR IF YOU OTHERWISE NEED
            ASSISTANCE DURING YOUR BACKCOUNTRY TRIP. YOU SHOULD NOT LOOK TO US TO ASSIST YOU;
            RATHER OUR AvAI APP PROVIDES A NOTICE TO YOUR DESIGNATED EMERGENCY CONTACT ABOUT
            YOUR FAILURE TO CHECK BACK IN, WHICH NOTICE WOULD NOT OTHERWISE OCCUR IN THAT
            SCENARIO WITHOUT USE OF THE AvAI APP.
          </p>
          <p>
            IN ADDITION, WE DO NOT GUARANTEE THAT BY USING THE AvAI APP THAT YOUR DESIGNATED
            EMERGENCY CONTACT WILL RECEIVE OUR NOTIFICATION THAT YOU HAVE FAILED TO CHECK BACK
            IN FROM A SCHEDULED BACKCOUNTRY TRIP, OR THAT UPON RECEIPT YOUR EMERGENCY CONTACT
            WILL BE ABLE TO LOCATE YOU AND PROVIDE OR FACILITATE THE ASSISTANCE YOU MAY NEED.
          </p>
          <p>
            You understand and agree that temporary delays and interruptions of the Services
            available through the AvAI app may occur as normal events. You further understand
            and agree that we have no control over third-party networks that you or your
            designated emergency contact may use in the course of our providing or attempting to
            provide our Services to you.
          </p>
          <p>
            Bottom line — AvAI may be used as a tool to assist in your safety plans, but should
            not be used as your sole safety plan; rather, it should be used in addition to your
            other safety plans, tools and training.
          </p>
        </section>

        <section>
          <h2>9. Disclaimer, liability, disputes</h2>
          <p className="mt-3">
            WE DO NOT WARRANT THAT THE SERVICES (A) WILL BE ERROR-FREE OR UNINTERRUPTED, (B)
            WILL WORK WITH AND BE COMPATIBLE WITH YOUR COMPUTER SYSTEMS AND/OR MOBILE DEVICES OR
            THOSE OF YOUR DESIGNATED EMERGENCY CONTACTS, NOR (C) WILL MEET YOUR EXPECTATIONS.
            ALL INFORMATION AND THE SERVICES ARE PROVIDED TO YOU ON AN &quot;AS IS&quot;, &quot;AS
            AVAILABLE&quot; BASIS, WITH ALL FAULTS, AND WITHOUT WARRANTY OF ANY KIND, EITHER
            EXPRESS OR IMPLIED. WE HEREBY DISCLAIM ALL WARRANTIES, EXPRESS AND IMPLIED,
            INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS
            FOR A PARTICULAR PURPOSE. WE FURTHER DISCLAIM ANY WARRANTY REGARDING NON-INTERRUPTION
            OF USE, DELAY, AND FREEDOM FROM BUGS OR VIRUSES. ANY USE OF OUR WEBSITE OR SERVICES
            ARE AT YOUR SOLE RISK.
          </p>
          <p>
            IN NO EVENT SHALL WE BE LIABLE TO YOU FOR DAMAGES, INCLUDING LOST PROFITS, LOST
            SAVINGS OR OTHER SPECIAL, INCIDENTAL, INDIRECT, CONSEQUENTIAL, PUNITIVE OR EXEMPLARY
            DAMAGES, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES, AND WHETHER BASED IN
            CONTRACT, TORT, STRICT LIABILITY OR ANY OTHER THEORY OF LIABILITY, ARISING OUT OF OR
            IN CONNECTION WITH THE USE OF OUR SERVICES.
          </p>
          <p>
            OUR MAXIMUM LIABILITY TO YOU ARISING OUT OF YOUR USE OF OUR SERVICES, OR ARISING
            UNDER THESE TERMS OF SERVICE, SHALL IN NO EVENT BE IN EXCESS OF THE TOTAL AMOUNT PAID
            BY YOU TO US FOR THE SERVICES DURING THE SIX (6) MONTH PERIOD IMMEDIATELY PRECEDING
            THE EVENTS GIVING RISE TO THE CLAIM, OR IF NO AMOUNTS HAVE BEEN PAID BY YOU TO US
            DURING THAT TIME PERIOD, THEN SUCH MAXIMUM LIABILITY SHALL IN NO EVENT EXCEED FIVE
            THOUSAND DOLLARS ($5,000).
          </p>
          <p>
            These Terms of Service shall be governed by and construed in accordance with the law
            of the State of Colorado, excluding its conflict of law rules, and the exclusive
            venue for any dispute arising hereunder shall be the state and federal courts
            located in Colorado.
          </p>
        </section>

        <section>
          <h2>10. Indemnification</h2>
          <p className="mt-3">
            You agree to defend, indemnify and hold Rocky Mountain Digerati LLC, its members,
            managers, officers, employees, contractors and agents harmless from and against any
            claims, damages, losses, liabilities, costs and expenses (including without
            limitation reasonable attorneys&apos; fees) arising out of or related to (a) your
            breach of these Terms of Service, (b) any inaccurate information you provide,
            including any emergency contact&apos;s name or phone number, (c) your failure to
            obtain an emergency contact person&apos;s permission to share their details and have
            them receive messages, (d) your misuse of the AvAI services, including false or
            malicious alerts, and (e) any claim by an emergency contact, family member, heir or
            other person claiming through you that arises from your use of the AvAI mobile app
            or the rmdig web portal; provided, however, that such indemnification obligations do
            not apply to the extent a claim results from our gross negligence or willful
            misconduct. This Section 10 is not subject to the limitation of liability in Section
            9 and survives termination.
          </p>
        </section>

        <section>
          <h2>11. Changes</h2>
          <p className="mt-3">
            We may update these terms from time to time; we will post changes here and update
            the date above, and notify you in the app of material changes before they take
            effect. If you do not agree to any changes we make from time to time, your sole
            remedy is to thereafter discontinue using our Services.
          </p>
        </section>

        <section>
          <h2>12. Contact</h2>
          <p className="mt-3">
            If you have any questions or would like to provide us with any information regarding
            our Services or to report any violations of these Terms of Service, you may contact
            Rocky Mountain Digerati LLC by email as follows:{" "}
            <a href="mailto:support@rmdig.ai" className="font-medium underline">
              support@rmdig.ai
            </a>
          </p>
        </section>
      </div>
    </>
  );
}
