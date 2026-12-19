# Portal data inventory: cookies and retention

Facts for counsel's Privacy Policy (v10.26.26 review, 2026-10-27): what the
rmdig portal (rmdig.ai) sets in a browser and what its database keeps, for how
long. AvServ's data (check-outs, alerts, contacts, device reports, incidents,
agreement acceptances) is AvServ's to list. These are facts about the code, not
policy wording. Update this file when a cookie, table or purge job changes.

## Cookies

The portal sets only the cookies it needs to sign people in and keep the site
secure. No analytics, advertising, pixel or tracking cookies, and no
`localStorage` or `sessionStorage`.

| Cookie | Set by | Purpose | Lifetime |
| --- | --- | --- | --- |
| `__Secure-authjs.session-token` | Auth.js | Keeps you signed in. Holds a random token; the session row it points at is in the portal DB (stored hashed). | 30 days, or until sign-out |
| `__Host-authjs.csrf-token` | Auth.js | Protects sign-in and sign-out forms against cross-site request forgery. | Browser session |
| `__Secure-authjs.callback-url` | Auth.js | Where to return after signing in. | Browser session |
| `__Secure-authjs.pkce.code_verifier` | Auth.js | Google sign-in only: secures the round trip to Google. | 15 minutes, cleared after sign-in |
| `rmdig_webauthn` | Portal ([lib/auth/webauthn-challenge.ts](../../lib/auth/webauthn-challenge.ts)) | One passkey challenge, signed and `httpOnly`. | 5 minutes, cleared when used |

Over plain HTTP in development the Auth.js names drop the `__Secure-`/`__Host-`
prefix. Sentry runs in the browser for error reporting with
`sendDefaultPii: false` and sets no cookies.

## What the portal database keeps, and for how long

Three daily jobs delete data on a schedule: SAR alert retention
([lib/sar/retention.ts](../../lib/sar/retention.ts)), SAR proof-document
retention ([lib/sar/proof-retention.ts](../../lib/sar/proof-retention.ts)) and
the cleanup of rows past use ([lib/retention/expired-rows.ts](../../lib/retention/expired-rows.ts)).
A legal hold on a SAR organisation (AvServ plan 81 D4) pauses deletion of
that organisation's data: a retention hold stops both SAR retention jobs for
it, and an erasure hold keeps its copies of a user's data when that user's
deletion request is carried out (the completion note names what was kept;
releasing the hold deletes it).
Everything else is kept while the account or organisation exists and is
removed by the CPA deletion process ([runbook](../runbook.md) "Data-deletion requests", 45
days from confirmation). Deleting a user row cascades to their sessions,
sign-in accounts, MFA rows, passkeys, memberships, tokens and security events.

| Data | What it holds | Kept |
| --- | --- | --- |
| Users | Email, name and display name, Google profile image (Google sign-in), salted password hash, encrypted TOTP secret, security-notice preference, linked AvAI account id, when the person confirmed they are 18 or older (`age_confirmed_at`), whether it is an RMDig drill login (plan 37: test accounts at RMDig addresses, never a real person's) | Until account deletion |
| Sign-in accounts | Google account link (provider ids and tokens) | Until account deletion |
| Passkeys, MFA recovery codes | Public key and metadata; recovery codes hashed | Until removed by the user, or account deletion |
| Sessions | Hashed token, created / last-seen / last-auth times, how the user signed in, browser user-agent string. No IP address. | Deleted at sign-out, or within a day of expiring (30 days without use) |
| Account security events | What changed and when: password, MFA, recovery codes, passkeys, sessions signed out, security-notice setting, App Lock reset code issued (never the code) | Until account deletion |
| Password-reset, email-verification, deletion-confirmation tokens | Hashed token, email, expiry | Valid 60 minutes / 24 hours / 24 hours; deleted 7 days after expiry. A deletion request someone confirmed is kept (next row). |
| Rate-limit counters | Hashed key (email, IP or phone hashed), attempt count, window start | Reset each window (at most 24 hours); deleted 7 days after the window started |
| Deletion requests | Email, hashed token, requested / confirmed / completed times, operator's completion note | Confirmed requests: kept as the record that the request was handled. Unconfirmed: deleted 7 days after the link expires. |
| SAR organisations | Team details, contact name, email, verified phone; status history; service-area history (each change, who made it, old and new area); the terms the team publishes for AvAI users who add it; whether it is an RMDig drill team (plan 37) | Kept as evidence once the team has history; never deleted (runbook "Removing a SAR org") |
| SAR proof-of-status documents | The file an applicant uploads (PDF, PNG or JPG; with the proof of authority, up to 4 MB together): a county registration, 501(c)(3) letter or ski-area letter, which may show people's names or IDs. Held in a private Vercel Blob store, not the database; staff open it through a route that logs each view | Deleted from Blob 1 year after a rejection, and 3 years after an approved team's Agreement ends (when it is withdrawn), unless a retention hold is open; a record of each deleted file (which file, why, when its clock started, when) is kept. A document replaced on resubmission is deleted by the next daily run (unless a retention hold is open), and recorded the same way. Files from before 2026-10-03 are in the old public store, deleted by hand if the job can't |
| SAR proof-of-authority documents | A second upload (AvServ plan 81 D3): a county or state SAR team's governing-body resolution or sheriff's or official's letter, or a ski patrol's consent letter from its ski area; optional for other teams. May show officials' names and signatures. Same private store and staff-only, logged route (`?doc=authority`) | As the proof of status: both files go together |
| SAR erasure-held copies | For a deletion request whose copies a team's erasure hold kept: which request, which team, AvServ's opaque alert or acceptance id, when it was kept and when it was deleted | Never deleted: the record of what the hold kept and that it went when the hold was released |
| SAR replaced proof documents | The Blob address of a proof file a resubmission replaced, when, and when it was deleted (the file itself goes on the next daily run) | The row is kept as the record; the file is deleted |
| SAR legal holds | Which organisation, which kind (retention or erasure), the reason staff gave, who set and released it and when, and the release reason | Never deleted: the record of why data was kept |
| SAR application declarations | On each submit and resubmit: the applicant's account, their role in the organisation as typed, when, whether it was a submit or a resubmit, the declaration version, and the declaration's wording as shown | Never deleted: kept as long as the team's record. Deleting the applicant's account clears the link to it; the role and wording stay |
| SAR Participation Agreement acceptances | The signer's typed name and title, their account, when, the Agreement version, the sha256 of the text shown, and Schedule A as shown (the team's details at the time, including its contact person's name, email and phone and its alert mailbox) | Never deleted: the record of the team's agreement. Deleting the signer's account clears the link to it; the typed name and title stay |
| SAR status decisions | Each decision on a team (submitted, approved, rejected, changes requested, suspended, leaving, withdrawn, re-verified), who made it, and the staff note. A patrol's approval note records the call to the ski area: who staff spoke to and the number used | Kept as evidence with the team; never deleted |
| SAR memberships, staff roles | Who belongs to which team or role, history logs. The membership log keeps a copy of each member's email | Until removed; logs, with the copied email, are kept as evidence after the member's account is deleted |
| SAR sync state | Per team and AvServ node: the last revision sent, the outcome, the error code, and when | Until the team row is deleted, which in practice is never |
| Patrol re-verification reminders | Which reminder (30 days, 7 days, lapsed) went out for which deadline, and when | No deletion job; kept with the team |
| Invitations (team, staff, advertiser) | Invitee email, role, hashed token, who invited them | Valid 14 days. Unaccepted: deleted 7 days after expiry. Accepted: kept as the record of who invited whom |
| SAR alerts received from AvServ | Alert, follow-ups, acknowledgements (which member marked it received), and the record of which members were emailed about it | Position and planned route removed 24 hours after the alert ends; the alert, follow-ups and acknowledgements deleted 90 days after it ends |
| SAR alert and map view logs | Which team member viewed which alert or the map, when | 365 days |
| Restriction review requests | The user's message and the operator's decision note | Until account deletion |
| Advertiser accounts, campaigns, creatives | Business details, contact, ad text, review history | Until removed; history logs kept |
| Announcements | Operator-written notices and their log | Indefinitely |

Volunteer sign-ups (`/collection_signup`) are never stored in the database;
each is an email to rmdig admins.

## Backups and service providers

- **Neon point-in-time restore:** 6 hours of history.
- **Nightly encrypted dump to Cloudflare R2:** each kept 30 days, then deleted
  by a bucket lifecycle rule. A deleted account can persist in a backup for up
  to 30 days.
- **Vercel request logs, Sentry error events, Resend email logs:** kept for
  each provider's plan retention. Not verified here. Check the account
  settings before quoting a number.
