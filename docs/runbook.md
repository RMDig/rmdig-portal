# rmdig-portal operator runbook

Common operator tasks for `rmdig.ai` (`app.rmdig.ai` redirects there; infrastructure "Domains and DNS"). This is the **how-to-operate** companion
to [infrastructure.md](infrastructure.md) (what's provisioned) and
`CLAUDE_BOOTSTRAP.md` (how the app is built).

> **Production-safety rule.** Several tasks below run SQL or scripts against the
> **production** Neon database. Before any of them: (1) confirm the connection
> string is the production branch, not dev or a disposable branch; (2) prefer the
> guarded scripts (`pnpm db:*`) over ad-hoc SQL; (3) for manual SQL, read the row
> first (`SELECT`) before you `UPDATE`/`DELETE`. There is no undo on a pooled prod
> connection.

## Connecting to production

Production is the **`production` branch (the default) of Neon project
`lingering-waterfall-99928244`** (org: Rocky Mountain Digerati). As of
2026-07-22 the Vercel Production `DATABASE_URL` is a **manually-set env var
pinned to that branch's pooled endpoint** — it overrides the Neon integration,
whose injected mapping had production traffic pointed at the `vercel-dev`
branch while the Vercel *Development* env held the production-branch URL
(discovered when migration 0009 "succeeded" but prod couldn't see the table).
If you re-connect or reconfigure the Neon integration, re-pin `DATABASE_URL`
by hand (below) before the next deploy. The dashboard saying "production" is not
proof: on 2026-10-02 it said so while the re-created value reached a database
without the portal schema, and every signed-in page failed until the re-pin.

**Since 2026-10-08 the Neon store is disconnected from the Vercel project. Don't
reconnect it.** Its Allowed Environments had drifted back to "All", so every
preview build got a full copy of production. Switching it to Production-only
re-created its variables under a `DATABASE` prefix, and from then on every new
production build reached a database without the portal schema (`/readyz`:
"schema behind"), even after a correct re-pin. Disconnecting deleted all of the
integration's variables and kept the hand-pinned `DATABASE_URL`, which is the
only database variable the portal reads. Previews use their own hand-set
variables ("Preview deployments" below).

### Re-pin the production `DATABASE_URL`

```bash
U=$(neonctl connection-string production --project-id lingering-waterfall-99928244 \
  --role-name neondb_owner --database-name neondb --pooled)
case "$U" in *ep-crimson-thunder-aqloj3r3-pooler*) echo "host ok";; *) echo "WRONG HOST, stop";; esac
psql "$U" -tAc "select to_regclass('public.rate_limits')"   # must print rate_limits
vercel env rm DATABASE_URL production -y
printf '%s' "$U" | vercel env add DATABASE_URL production --sensitive --yes; unset U
vercel env ls production | grep -E ' DATABASE_URL '        # must list it before you deploy
```

Then deploy it the safe way ("Test a production env change" below), never with
a plain `vercel redeploy`, which puts an untested build straight onto rmdig.ai.

For **Production**, don't pass a git-branch argument to `vercel env add`. With
`""` it adds nothing and says nothing, and a redeploy then runs with no
database URL at all (2026-10-02, about 20 min of 500s).

### Test a production env change

Any change to Production env vars reaches users only with the next build.
Build one without putting it live, check it, then promote it:

```bash
git -C ~/Scripts/rmdig-portal worktree add /tmp/rmdig-main origin/main
cp -R ~/Scripts/rmdig-portal/.vercel /tmp/rmdig-main/
cd /tmp/rmdig-main && vercel deploy --prod --skip-domain     # prints the new deployment URL
vercel curl https://<new-deployment-url>/readyz              # must be "ready", schema "ok"
vercel promote https://<new-deployment-url>                  # only after that
curl -s https://rmdig.ai/readyz
cd ~ && git -C ~/Scripts/rmdig-portal worktree remove --force /tmp/rmdig-main
```

`/readyz` then reports `"commit":"unknown"` (a CLI build has no git metadata)
until the next merge deploys. If a bad build does go live, restore the last good
one with `vercel promote <its URL>`: on the Hobby plan `vercel rollback` only
goes back one deployment, which after two bad builds is another bad one
(2026-10-08). On Pro it can go back further ("Vercel plan and spend management").

`vercel env pull --environment production` does NOT work for secrets anymore —
integration vars are marked sensitive and pull as empty strings. Get the URL
from the Neon CLI instead:

```bash
pnpm dlx neonctl connection-string production \
  --project-id lingering-waterfall-99928244 --role-name neondb_owner --database-name neondb --pooled
# then run one command against it, e.g.:
DATABASE_URL="<that url>" pnpm db:migrate
```

**Never** point `pnpm test:e2e` or the E2E `global-setup` at this URL;
those seed/mutate the `users` table (they refuse to run without `E2E_ALLOW_DB=1`
precisely so this can't happen by accident).

### Read-only production access

For looking things up from the repo without the owner role:

```bash
pnpm prod:read "SELECT status, count(*) FROM sar_orgs GROUP BY 1"
pnpm prod:read --json "SELECT id, name FROM sar_orgs WHERE status = 'pending'"
```

It connects as **`portal_reader`** through `PROD_READ_URL` in `.env.prod-read`
at the repo root (gitignored by `.env*`; one per machine; never in Vercel or
GitHub). The role can `SELECT` every portal table but no credential column:
password hashes, the encrypted TOTP secret, and every token or token hash. So
`SELECT *` fails on `users`, `sessions`, `accounts` and the token tables:
name the columns. Emails, names and SAR records are readable, so treat the
URL like any other secret. Writes fail three ways: the role has no write
grant, its transactions default to read-only, and the script runs each query
in a `READ ONLY` transaction and refuses any role but `portal_reader`.
Statements time out after 30 s; at most 3 connections.

**Set up (once).** In the Neon console, open the SQL editor on the
`production` branch (database `neondb`, role `neondb_owner`) and run:

1. `CREATE ROLE portal_reader WITH LOGIN PASSWORD '<long random password>';`
   Create it in SQL, not on the console's Roles page: roles made there join
   `neon_superuser`.
2. The whole of [scripts/sql/portal-reader-grants.sql](../scripts/sql/portal-reader-grants.sql).
3. On each machine, write `.env.prod-read`:
   `PROD_READ_URL=postgresql://portal_reader:<password>@<production pooled host>/neondb?sslmode=require`
   (the host is the one in the owner URL, `ep-crimson-thunder-aqloj3r3-pooler…`).
4. Check: `pnpm prod:read "SELECT current_user"` prints `portal_reader`, and
   `pnpm prod:read "SELECT password_hash FROM users LIMIT 1"` fails with
   `permission denied`.

**After a migration** that adds a table or column, re-run the grants file: grants
are per column, so anything new stays unreadable until then (`permission
denied` from `prod:read` is the sign). `tests/integration/portal-reader-grants.test.ts`
checks the file against every migration.

**Revoke:** `DROP OWNED BY portal_reader; DROP ROLE portal_reader;`, or rotate with
`ALTER ROLE portal_reader PASSWORD '<new>'` and update each `.env.prod-read`.

## Grant a platform role

Platform roles gate the `/admin` area:

| Role | Can |
|---|---|
| `rmdig_admin` | everything operator-side: staff, terms review, deletion requests, announcements, AvServ checks, ad approvals. Not SAR decisions on its own. |
| `rmdig_sar_approver` | the SAR approvals queue and every decision in it: approve, reject, request changes, suspend, leaving, withdraw, reactivate, re-verify a patrol, resync, view proof documents. Gets the new-application and patrol re-verification emails. |
| `rmdig_reviewer` | ad approvals only (plus restriction reviews, open to all staff). |

Only an `rmdig_admin` grants or revokes roles, on **Admin → Team**
(`/admin/team`): an invitation by email that the person accepts by link (their
signed-in email must match), confirmed with the admin's password and logged in
`platform_role_log`. The last `rmdig_admin` and the last `rmdig_sar_approver`
can't be revoked. Migration 0024 made every `rmdig_admin` at the time a SAR
approver too (logged as a grant with no actor); an admin added later gets the
approver role only by invitation. An approver can't approve or re-verify an
org they submitted or belong to (any membership role), so keep at least two
approvers who aren't members of the same team.

Break-glass, when no admin can sign in (the user must have **signed up
first**; idempotent):

```bash
DATABASE_URL=<prod-url> pnpm db:seed-admin you@example.com
```

`db:seed-admin` grants `rmdig_admin` only. That admin then invites themselves
as SAR approver on `/admin/team` if needed.

## Review a SAR org application

SAR org applications are reviewed in the UI — no SQL needed. Each new or
resubmitted application emails every SAR approver with a link to its row.

1. Sign in as a user with `rmdig_sar_approver` (see "Grant a platform role").
2. Go to **Admin → SAR approvals** (`/admin/sar-approvals`).
3. Each pending org shows its submitter, its kind (search & rescue team or
   ski-area patrol), its operating status, a service-area map, and "View document"
   (proof of status, opened through the staff-only route; see "SAR proof
   documents"). Verify the org is real (registration / 501(c)(3)) and the service
   area is sane. **Proof of authority** (AvServ plan 81 D3) is required, and
   always on file, for a county or state SAR team (a resolution of its
   governing body, or a letter from its sheriff's office or another responsible
   official) and for a ski patrol (its ski area's consent letter). Check it
   names this organization and comes from that body. Other teams may add one.
   The row also shows the **applicant's role** and their **declaration**
   (AvServ plan 81, Application Part 2): who ticked it, when, on submit or
   resubmit, and the wording as ticked. Every submit and resubmit records one
   in `sar_application_declarations`, which never changes or deletes a row.
   An org that applied before 2026-12 shows "Not recorded". Check the role
   fits someone who can apply for this organization; ask on the call-back if
   it doesn't. A change to the declaration's wording is a new version in
   `lib/sar/application-declaration.ts` (counsel's text replaces version 1 in
   plan 81 P7).
4. **Ski-area patrols:** before approving, call the ski area on a number you find
   yourself (its website or a directory listing), never one from the application,
   and confirm the patrol and its contact person (AvApp doc 36 §9.3). Note the
   call in the approval note (required for a patrol; staff-only, kept in
   `sar_org_status_log`, never emailed). "Mark re-verified" takes the same note
   for the yearly call-back.
5. **The activation checklist** (owner G2, 2026-11-11; plan 33 §6.9), on every
   pending team, in the Approve form. Approve stays disabled until every item
   passes, and the action checks it again with fresh facts:
   1. **Call-back** on the team's publicly listed number (for every team, not
      only patrols): a number you find yourself, never one from the
      application. Enter the number and who you spoke to.
   2. **Channels:** two or more members, one an admin, and a confirmed on-call
      email (read from the team).
   3. **Test alert** from every node, received on both paths (AvServ
      `sar_test_alert.md`). Press **Send test alert** on the row: every node in
      `AVSERV_NODE_URLS` sends the team a message to its portal and an email
      with a six-digit code to its confirmed on-call address. Tell the team
      (on the call-back) to open its **Alerts** page, where an admin or
      dispatcher marks each node's message received and enters each node's
      code. Reload the approvals page to see it; the row shows what each node
      reported and what the team has proved. It passes only when every
      configured node is proved on both paths, within 14 days. A failed node
      (unreachable, `429` with its wait, `sar_off`, a channel `failed` or
      `not_configured`) is shown as AvServ reported it, never retried: fix the
      cause, then **Send a new test**. A node added since the test (avserv-1)
      needs a new one. Five wrong codes lock that node's code until a new test.
      Until AvServ ships the route (R13), every node answers `http_404`, so **a
      real team can't be approved until it exists** (owner, 2026-11-11).
   4. **Terms and area:** published terms, which you confirm carry counsel's
      floor clauses; and, if the area is over the large-area threshold, that
      you've checked it with the team.
   5. **Participation Agreement:** an admin of the team accepted the current
      version on the team's Agreement page (`/sar/<orgId>/agreement`; see
      "Participation Agreement" below). Until counsel's text is published
      (plan 81 P7) this item fails for every team, so no real team can be
      approved.

   Every answer and check is recorded with the approval
   (`sar_org_status_log.checklist`, version 3 since item 5; older approvals
   are version 2). During the beta (3–5 teams) one reviewer
   approves, recorded "beta, single review". Before general release a second,
   independent reviewer is required and re-reviews each beta team.
6. Choose one:
   - **Approve** → status `approved`; the org admin can now invite members. Emails the submitter.
   - **Reject** (reason required) → status `rejected`. Emails the submitter the reason.
   - **Request changes** (note required) → stays `pending`; emails the submitter what to fix.
     Their admins see your note on `/sar/pending` and can **edit and resubmit**
     (`/sar/<orgId>/edit`): every field except the verified phone, plus a redrawn
     area and a replacement document if they choose. An area AvServ would
     refuse (over 1 MiB once simplified, or too many points) is refused at
     submit and resubmit, as on the Service area tab. A resubmission logs
     `resubmitted`, clears your note and emails all staff. Approved orgs
     can't be edited this way (§0).

Every action appends to `sar_org_status_log` (append-only audit) and is attributed
to you. Manual approval is non-negotiable — safety-of-life alerts must never route
to an unverified org.

A decision applies only to the version you're looking at: if the applicant
edits the application, or another reviewer decides it, after your page loaded,
your decision is refused with "This organization changed after you opened the
page". Reload and review again. You can't approve (or re-verify) an
organization you submitted or are a member of; another approver has to.

## SAR team sync to AvServ

The portal is the only place a SAR team is approved, suspended, re-verified or
withdrawn; AvServ only stores what the portal sends (AvServ
`sar_team_sync.md`). The portal PUTs the team's current state to **every** node
in `AVSERV_NODE_URLS` (today avserv-2 and avserv-3) after: approve, suspend, mark
leaving, withdraw, patrol re-verification, publishing team terms, and an approved
team changing its own service area. Each send bumps the org's revision; AvServ
keeps the highest per node.

- **Area changes** (plan 33 D3): an approved team's admins redraw its area on
  the team's **Service area** tab. Nothing is approved: the area is refused only
  if AvServ would refuse it (over 1 MiB once simplified, or too many points).
  Before saving, the page warns (never blocks) when the area is larger than Las
  Animas County (~12,362 km²) or overlaps other live teams, naming them and
  offering the area without the overlap. Applicants see the size warning but
  never other teams' names: you see overlaps when you review. Any area can be
  drawn or typed as corner points (the keyboard path). The area is saved with a row in `sar_org_area_log` (old and new shape, who, when), synced,
  and every SAR approver gets an informational email. A node that didn't take it
  shows here as a failed sync (Sentry `sar.area.sync_incomplete`): resync. To
  stop a team misusing its area, suspend it.

- **Per-node status** is on each org in **Admin → SAR approvals**: revision,
  usable or not, last accepted time, or the failure code. **Resync to AvServ**
  resends the current state.
- **Waiting for published team terms:** an approved team isn't sent until it has
  published terms (its services). Publishing them sends it.
- **A failed node** (`unreachable`, `sar_capture_unavailable`, `http_5xx`) is logged
  as `sar.sync.node_failed`. Press Resync once the node is back; a node that missed
  a PUT also converges from its peer. **409** (`revision_conflict`,
  `terms_version_conflict`) is a portal bug, so investigate before resyncing.
- **Recovery** (plan 33 §6.9 F4; AvServ `sar_team_sync.md` §5.4): after every
  sync the portal reads each node's own view of the team. A node that can't use
  it says what fixes it (`remedy`) and how many alerts it holds back
  (`waitingAlerts`); the row's detail shows both ("fix: …; N alerts waiting"),
  and "last read failed" when the read didn't answer (the last good read stays).
  For an active team, the team's pages show a red banner with what to do, and its
  admins are emailed once per new problem per node. The fix itself resumes
  delivery: the next sync moves the held alerts back to sending. Two remedies are
  staff's: `resync` (Sentry `sar.recovery.resync_needed`): the node check sends
  it again within 5 minutes; press Resync if it persists;
  `renew_verification`: the patrol's yearly call-back. `contact_staff` on an
  active team means AvServ and the portal disagree on its status: investigate.
  Sentry `sar.recovery.over_capacity` means a node bound more check-outs than the
  team's limit (only the cross-node race can do that). The node check
  (`/api/cron/sar-node-check`, every 5 minutes, `lib/sar/node-check.ts`) also
  reads every approved and leaving team between syncs, so a problem that starts
  then (an email bounce) shows within minutes. It sends a team again to any node
  whose sync failed, that asked for a resync, or that was added to
  `AVSERV_NODE_URLS` since; never after a drill refusal. A node still failing
  an hour after its last success is Sentry `sar.sync.retry_failing`.
- **Check-out limit** (plan 33 9.7, D5): a team's admins set the most
  check-outs AvServ binds to the team at once on its **Check-outs** tab (1 to
  10,000, or blank for no limit; `sar_orgs.max_active_checkouts`, each change in
  `sar_org_settings_log`). It's synced as `maxActiveCheckouts` only while set,
  so an uncapped team's body is unchanged, and a capped team is held ("Waiting
  for every node to support the team's check-out settings") until every node
  reports sync revision 2. AvServ enforces it at bind; check-outs already bound keep the
  team. The tab shows each node's count. Each node counts its own, so the
  cross-node race can go one over: that's Sentry `sar.recovery.over_capacity`,
  expected now and then, not a fault. A node refusing it (`capacity_invalid`)
  means the portal and AvServ disagree on the range: investigate.
- **Approvals** (plan 33 9.8, D4; AvServ `sar_terms.md` §6): on the same tab a
  team's admins choose who can name the team: anyone who accepts its terms
  (`open`, the default) or only people the team approves (`confirm_first`,
  `sar_orgs.acceptance_mode`, synced as `acceptanceMode` only when confirm-first,
  behind the same revision 2 hold). A confirm-first team gets an **Approvals**
  tab: every node's list, merged by acceptance, with Approve, Decline and
  Withdraw approval. Each view is logged on each node as a disclosure to the
  admin reading it (`data_share_log`, `approval_request`). A decision is
  recorded in `sar_approval_decisions` before it's sent to every node with one
  idempotency key, then each node's answer; one node taking it is enough
  (AvServ replicates). People who accepted before the switch count as approved.
  A decline never unbinds a check-out. The tab names any node it couldn't read
  and never shows a list as empty unless every node said so. A
  `path_not_allowed` there, or on the "Approvals list" AvServ check, means the
  portal's key lacks `sar_approve`: ask AvServ to add it to
  `AVSERV_SERVICE_KEY_SCOPES` on both nodes. `sar_capture_unavailable` means a
  node is below `SARApplierVersion` 7.
- **New-request email** (plan 33 9.8; owner 2026-11-12): every 5 minutes
  (`/api/cron/sar-approval-notify`, `lib/sar/approval-notify.ts`) the portal
  reads each confirm-first team's count-only summary on every node (AvServ
  `sar_terms.md` §6a: no names, no reader, no disclosure row) and emails the
  team's admins when someone newer than the last email is waiting. The email
  names nobody and gives no count ("Someone is waiting for your team's
  approval"); `[DRILL]` for a drill team. The newest time emailed about is
  `sar_orgs.approval_notified_through` (migration 0045), set only once an admin
  was told. A node that can't be read is logged (`sar.approval_notify.node_failed`);
  no node at all goes to Sentry (`sar.approval_notify.unread`). The "Approval
  summary" AvServ check fails on a node without the route.
- **Leaving:** "Mark leaving" stops new offers; check-outs already bound keep the
  team until they end. **Undo leaving** makes it active again (AvServ is sent
  `approved`). A team's admins can do both themselves on the team's **Leaving**
  tab (plan 33 §6.9), until it's withdrawn; every change is logged ("By the
  team"), synced, and emailed to SAR approvers, with nothing to approve. A team
  whose notice didn't reach every node shows in Sentry as
  `sar.leaving.sync_incomplete`: press Resync. **Withdraw** works only once every node reports
  `openBindings: 0` (it asks both). A node that doesn't answer, or hasn't received
  the team (press Resync first), blocks it: withdrawing early would stop alerts for
  check-outs still bound to the team. **Suspend** stops alerts to the team at once, even for
  bound check-outs.
- **Ski patrols:** approval sets `verifiedAt` and `reverifyBy` (12 months). After
  the call-back, "Mark re-verified" renews them. AvServ won't use a patrol past
  `reverifyBy`.
- **Re-verification reminders:** a daily Vercel cron (`vercel.json`, 15:00 UTC)
  calls `/api/cron/patrol-reverify` with `Authorization: Bearer $CRON_SECRET`.
  At 30 days out, rmdig admins (with the number on file) and the patrol's admins
  are emailed; at 7 days, rmdig admins only; once lapsed, both. Each stage goes
  out once (`sar_reverify_reminders`); re-verifying starts the stages afresh. If
  every email for a stage fails, it's retried the next day
  (`sar.reverify.stage_unsent`). `CRON_SECRET` unset: the route answers 503 and
  logs `cron.patrol_reverify.unconfigured`. To run it by hand:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://rmdig.ai/api/cron/patrol-reverify`.

## SAR team terms

Each SAR team writes the terms users accept when they add it, and chooses the
services it provides through AvAI (AvServ plan 41; AvApp plan 47 §2.13). Org
admins edit them at `/sar/<orgId>/terms`; **rmdig admins** review them at
**Admin → Team terms review** (`/admin/sar-terms`).

- **Services (capabilities):** missed check-ins from users who added the team;
  Send Help from users who added it; "Also send help" from users in its area who
  didn't add it; being named in a contact's alert; the anonymised area map
  (stays off until counsel approves it). Incident Detection alerts come later.
  Every service currently uses the portal channel.
- **Wording check:** the editor and both actions refuse anything about
  availability, hours, coverage, response times, monitoring, being on call, a
  duty or promise to respond, guarantees, and the forbidden public claims. The
  team can save a draft that fails it, but can't submit or publish one.
- **Review:** read it as a user would. **Publish** fixes the version number (1, 2,
  3…), the SHA-256 of the exact text, and whether users must accept again
  (false only when the text is byte-identical and services were only removed).
  **Send back** needs a note, which the team's admins see and receive by email.
- **Published is final.** A database trigger refuses any change to a published
  version; changes are a new version. Counsel's standard clauses are added when
  they arrive.
- **Publishing sends the team to AvServ** with its new terms version (see SAR
  team sync to AvServ).

### On-call email (plan 33 9.10)

AvServ emails each team's confirmed on-call address directly with every alert
whose terms list `email`, alongside the portal channel (AvServ
`sar_team_sync.md` §5.5). Owner decision G1 (2026-11-11): a team has one
before its first terms.

- **Setting it:** a team admin enters it in **On-call email** on the team's
  Terms page. A link goes to that address (24 hours, 5 a day per team). Opening
  it shows a **Confirm this address** button, with no sign-in, since it's usually
  a shared dispatch inbox. The page alone changes nothing, so a mail scanner
  that opens links can't confirm it. Confirming syncs the team.
- **Changing it:** the current address keeps receiving alerts until the new one
  is confirmed. There is no "remove": published terms that list email need it.
- **Terms:** a team can't submit terms until the address is confirmed. Versions
  submitted after that list `portal` and `email` for every alert service, and a
  version that adds email makes users accept again. Staff publish refuses a
  version that lists email without a confirmed address, and the sync holds such
  a team ("the terms send by email, but the team has no confirmed on-call
  email") rather than send AvServ a body it refuses.
- **Bounces** show in each node's `channelStatus` (F4 adds them to the team page).
  AvServ pages its own on-call for them (`SARTeamEmailBounced`).
- **Records:** `sar_orgs.oncall_email` and `oncall_email_verified_at`; each
  request in `sar_oncall_email_verifications` (who asked, when it was
  confirmed). Unconfirmed links are deleted a week after they expire
  (`/api/cron/expired-rows`).

## AvServ checks

**Admin → AvServ checks** (`/admin/avserv-checks`, rmdig admins) makes one harmless
call per portal feature to every configured node, through the portal's own client
code: team sync (`sar_sync`), the red alerts feed and the deletion lookup
(`sar_feed`), "Mark received" (`sar_ack`), the approvals list and its count-only summary
(`sar_approve`, plan 33 9.8) and the email lookup (`account_lookup`).
The ids are made up, so nothing is written on AvServ; the email lookup checks
`probe@example.com`, which AvServ logs only as a hash, with you as the reader.

- **Pass** is the answer an unknown id should get (`sar_team_unknown`,
  `sar_alert_unknown`, or an empty result).
- **`path_not_allowed` / `http_403`**: `svc-key-portal-1` lacks that route group on
  that node. Ask AvServ to add it.
- **`unreachable`, `http_5xx`**: the node is down or failing; see Outages and rollback.
- `portal_fault: …` mentioning the signing key: the key in Vercel is missing or
  malformed (see "AvServ service key").

**Node health** (`node_health`; AvServ `docs/contracts/node_health.md`) follows: per
node, an overall row, then free space on the Docker VM disk, the database disk
(PGDATA) and the backup-ring disk, and the last daily Docker cleanup. AvServ sets
each status; the portal only shows it. A disk **warns** below 20% free and **fails**
below 10%; the cleanup warns if it failed, never ran, or last ran over 48 h ago; a
check AvServ can't read shows as a warning with its reason. A warning means ask
AvServ to free space or look at the cleanup; a failing disk also pages the operator
through AvServ's Prometheus (`DiskSpaceCritical`). Disk numbers stay here, never on
the public status page.

Run it after an AvServ release, after a key change, and before a drill. Each run is
logged as `avserv.checks.run`, at error level if anything failed. The same checks
(without the email lookup) also run daily at 14:00 UTC (`/api/cron/avserv-checks`,
as `portal-user:cron`); a failure answers 503, logs `cron.avserv_checks.failed` and
goes to Sentry. Node-health warnings don't fail the run: they log
`cron.avserv_checks.warned` and go to Sentry as warnings.

## Map basemap (MapTiler)

Every portal map uses one basemap (`components/map/basemap.ts`): **MapTiler
Outdoor** (contours, hillshade) when `NEXT_PUBLIC_MAPTILER_KEY` is set, otherwise
the free OpenStreetMap tiles.

- **Account:** MapTiler Cloud, **Flex** plan (commercial use; the free plan is
  non-commercial). Ask MapTiler for their data-processing agreement; the privacy
  policy lists them as a provider.
- **Key:** create one in MapTiler → API keys, **restricted to allowed origins**
  `https://rmdig.ai` and `https://*.vercel.app` (previews). It's public by design
  (the browser sends it with every tile request), so set it as a plain env var in
  Vercel for Production and Preview. It's inlined at build: redeploy after changing it.
- **If MapTiler fails** (bad or revoked key, outage), each map falls back to
  OpenStreetMap so its layers (areas, alert dots, routes) still draw, logs
  `basemap: MapTiler style failed…` in the browser, and reports
  `basemap.fallback` to Sentry. A run of those means fix the key or check MapTiler.
- **Usage:** each map shown is one MapTiler session; Flex includes 25,000 a month.

## AvServ service key

The portal signs every AvServ call with an Ed25519 key, whose public half AvServ
holds for the kid (`svc-key-portal-1` today, the same on both nodes). Three
Production env vars:

| Variable | Value |
|---|---|
| `AVSERV_SERVICE_JWT_SIGNING_KEY_B64` | one line: `base64 -i key.pem \| tr -d '\n'`, sensitive, no quotes |
| `AVSERV_SERVICE_JWT_KID` | `svc-key-portal-1` |
| `AVSERV_SERVICE_JWT_KEY_SHA256` | the public fingerprint AvServ reports for the kid |

- **Check a key file** without printing it: `head -c 27 key.pem` shows
  `-----BEGIN PRIVATE KEY-----`, and
  `openssl pkey -in key.pem -pubout -outform DER | shasum -a 256` must equal AvServ's
  fingerprint for the kid (`svc-key-portal-1`:
  `75f978cdde3238996af7772bed2691005e48657aa6e3794fa9603e494e6d735e`).
- **Set it:** `base64 -i key.pem | tr -d '\n' | pbcopy`, then
  `vercel env add AVSERV_SERVICE_JWT_SIGNING_KEY_B64 production --sensitive` and paste.
  Env changes need a new deployment.
- **The build checks it** (`scripts/check-service-key.ts`, in `vercel-build`): with a
  real `AVSERV_BASE_URL`, the build fails unless the key loads as Ed25519 and matches
  `AVSERV_SERVICE_JWT_KEY_SHA256`. A failed build never goes live; the last good
  deployment keeps serving. The build log prints the kid and fingerprint.
- **Rotate with overlap** (AvServ confirmed 2026-10-06):
  1. Mint the new key (`openssl genpkey -algorithm ed25519 -out svc-key-portal-2.pem`)
     and send AvServ the public half
     (`openssl pkey -in svc-key-portal-2.pem -pubout`) and its fingerprint.
  2. AvServ **adds** `svc-key-portal-2` to `AVSERV_SERVICE_KEYS` and lists both kids
     with all route groups in `AVSERV_SERVICE_KEY_SCOPES`, one node at a time. Wait for
     them to confirm both nodes.
  3. **Switch** the portal: set the new `_B64`, `AVSERV_SERVICE_JWT_KID=svc-key-portal-2`
     and its `_SHA256` together, redeploy, and run Admin → AvServ checks.
  4. AvServ **removes** `svc-key-portal-1`. Delete the old key file.

### Device-admin key (signing a phone out)

A second key, `svc-key-portal-device-admin-1`, signs **only** the revoke routes
(revoke, revoke preview, revoke-others, App Lock reset code; plan 36 S3). AvServ
grants its kid the `device_admin` group and nothing else, and the everyday key
never gets `device_admin`. Until it's set, Settings → Devices says signing a phone
out "isn't available yet"; the portal never signs a revoke with the everyday key.

1. **Wait for AvServ:** they install the kid only after their revoke build (plan 52
   PR B) ships on both nodes (AvServ runbook "Portal device-admin key").
2. **Mint it on your machine:** `openssl genpkey -algorithm ed25519 -out
   svc-key-portal-device-admin-1.pem`. Send AvServ the public half
   (`openssl pkey -in svc-key-portal-device-admin-1.pem -pubout`) and its fingerprint
   (`openssl pkey -in svc-key-portal-device-admin-1.pem -pubout -outform DER | shasum -a 256`).
3. **When AvServ confirms both nodes,** set three Production env vars together:
   `AVSERV_DEVICE_ADMIN_JWT_SIGNING_KEY_B64` (one base64 line, `--sensitive`),
   `AVSERV_DEVICE_ADMIN_JWT_KID=svc-key-portal-device-admin-1`, and
   `AVSERV_DEVICE_ADMIN_JWT_KEY_SHA256`. Redeploy. The build checks the key the same
   way (absent is fine; present and wrong fails the build).
4. **Check:** Settings → Devices shows "Sign out this phone". Open the preview on a
   test phone and cancel; no revoke is sent until you confirm.

Store the key file with the everyday one (password manager), never in the repo.

## Content-Security-Policy

The full policy (plan 36 H1) is built per request in `lib/csp.ts` and sent by `middleware.ts`
with a fresh nonce. It is the **only** CSP header a page gets, and it carries the old baseline
(`frame-ancestors`, `object-src`, `base-uri`). The maintenance 503 page sends its own closed
policy (`MAINTENANCE_CSP`). **Never add another `Content-Security-Policy` header** (in
`next.config.ts` or the middleware): Vercel copies response headers onto the request after the
middleware runs, where a nonce-less one replaced the nonce policy before the render and left
every script without a nonce (2026-10-20; `next start` doesn't do this, so local e2e can't catch
it). `X-Frame-Options: DENY` also blocks framing. Check a deploy with
`curl -s https://rmdig.ai/ | grep -o '<script[^>]*nonce=' | wc -l`: it should be well above zero
(the page is one line, so `grep -c` reads 1). The only scripts without a nonce are
`application/ld+json` blocks, which browsers don't run.

**Report-Only first (S-D9).** The policy shipped as `Content-Security-Policy-Report-Only` for
2026-10-20 → 28: it blocked nothing and reported what it would block. Violations are still
reported the same way now that it's enforced. Production reports go to Sentry (the portal project,
Issues, search `event.type:csp`). Previews and local dev report to the browser console only.

**Reading reports.** Each names the directive and the blocked URL. Browser extensions cause
noise (`chrome-extension://`, `moz-extension://`, injected inline scripts): ignore those. A real
one is a host or script the site itself loads: add it to `lib/csp.ts` (with a test) or remove the
load.

**Enforcing.** Enforced since 2026-10-28 (`ENFORCE_CSP = true` in `middleware.ts`), after
a Report-Only week. Reports keep arriving in Sentry the same way; a real one now means
something was blocked, so fix it promptly. Check after any deploy that touches it:
`curl -sI https://rmdig.ai/ | grep -i content-security`, then sign in and open `/map` with
the browser console open.

**Rolling back an enforced policy** that breaks a page: set `ENFORCE_CSP = false` and
redeploy, or promote the previous deployment with `vercel promote <its URL>` (see "Test a
production env change": Hobby has no `vercel rollback`).

## Key rotation

Every secret the portal holds, in one place (plan 36 H7). **Cadence:** "yearly" means at
least once a year **and** at once on any suspected leak. **Last rotated:** fill it in on each
rotation; "—" means never rotated since it was set up. Every change is a Vercel env change,
so it needs a redeploy (`vercel redeploy <deployment>`). For sensitive vars, keep the value
in the password manager: Vercel won't show it again.

| Secret | Cadence | How | What rotating it breaks | Last rotated |
|---|---|---|---|---|
| `NEXTAUTH_SECRET` | yearly | `openssl rand -hex 32`, set in Vercel **and** the GitHub Actions secret, redeploy | Open sign-in and re-auth forms, passkey challenges (5 min) and phone-verify proofs in flight. Check you're still signed in after the redeploy | — |
| `LOG_PSEUDONYM_KEY` | on leak | `openssl rand -hex 32`, set in Production (`--sensitive`), redeploy. Production builds fail without it (plan 36 H6) | Log correlation only: an address's pseudonym changes, so lines before and after the redeploy don't match. Nothing stored uses it | — |
| `MFA_ENCRYPTION_KEY(S)` | yearly | "Rotating the MFA encryption key" (overlap, `pnpm mfa:reencrypt`) | Nothing, with overlap. Retiring a key before re-encrypting breaks those users' two-factor | — |
| `SAR_PAYLOAD_KEYS` | yearly | New key **first**, old kept: `s2:<new>,s1:<old>`; redeploy. Old alerts are deleted by retention within 90 days of ending, so remove `s1` after the check below shows 0 | Nothing, with overlap. Removing a key still in use breaks that team's Alerts page (loudly) | — |
| `AVSERV_SAR_INTAKE_KEYS` | yearly, per node | "SAR alert intake": add the new pair, redeploy, switch the node, remove the old | Nothing, with overlap (a node mid-switch gets `401`, which AvServ retries) | — |
| AvServ service key (`AVSERV_SERVICE_JWT_*`) | yearly | "AvServ service key": rotate with overlap via AvServ | Nothing, with overlap. Without it, every AvServ call fails (the build check catches a bad key) | — |
| Device-admin key (`AVSERV_DEVICE_ADMIN_JWT_*`) | yearly | "Device-admin key": same overlap via AvServ | Signing phones out, until AvServ has the new kid | — |
| Erasure key (`AVSERV_ERASURE_JWT_*`) | yearly | Same as the device-admin key: mint a new kid, AvServ installs it on both nodes (`account_erasure.md`), then set the three vars and redeploy | **Erase in AvServ** on the deletion queue, until AvServ has the new kid; erasure by hand still works | — |
| `CRON_SECRET` | yearly | `openssl rand -hex 32`, set, redeploy | Nothing: Vercel sends the current value to each cron | — |
| `DATABASE_URL` (Neon password) | yearly | "Rotating the database password" | Every DB call until the new URL is deployed; backups until the GitHub secret is updated | — |
| `GOOGLE_CLIENT_SECRET` | yearly | Google Cloud console: add a secret, set it, redeploy, then disable the old one | Google sign-in, if the old one is disabled first | — |
| `RESEND_API_KEY` | yearly | Resend: new key, set, redeploy, delete the old | Email, until redeployed | — |
| `TWILIO_AUTH_TOKEN` | yearly | Twilio: secondary token, set, redeploy, promote it | Phone verification, until redeployed | — |
| `SENTRY_AUTH_TOKEN` | yearly | Sentry: new org token, set (build only) | Source-map upload in builds | — |
| `BLOB_READ_WRITE_TOKEN` | on leak | Vercel Blob store: rotate token | Proof uploads and the admin proof view, until redeployed | — |
| `NEXT_PUBLIC_MAPTILER_KEY` | on leak (public by design; locked to our origins) | MapTiler: new key, set, redeploy, delete the old | Map tiles fall back to OpenStreetMap until redeployed | — |
| GitHub Actions secrets (`NEON_API_KEY`, `R2_*`, `PROD_DATABASE_URL`, `PROD_MIGRATIONS_READ_URL`) | yearly | New value at the provider, update the repo secret (infrastructure.md lists them) | The job using it (backups, the migration guard, E2E branches) until updated | — |
| Backup age key | on leak | "Database backups": new keypair, update `AGE_PUBLIC_KEY`; **keep the old private key** until its backups expire (30 days) | Nothing new; old backups need the old private key | — |

**`SAR_PAYLOAD_KEYS` check** (read-only, on the production branch): count alerts still sealed
with the old kid before removing it.

```sql
SELECT count(*) FROM sar_intake_messages
WHERE payload::text LIKE '%"v1:s1:%';
```

## Rotating the MFA encryption key

TOTP secrets are encrypted with a key id (plan 36 H3, `lib/auth/mfa-keys.ts`), stored as
`v1:<kid>:…`. The original `MFA_ENCRYPTION_KEY` is kid **`k1`**. `MFA_ENCRYPTION_KEYS`
(`kid:hex,kid:hex`) adds keys; **its first entry encrypts new secrets** and every listed
key still decrypts. Both are sensitive Production env vars, so keep each key's value in the
password manager: Vercel won't show it again.

1. **New key:** `openssl rand -hex 32`. Save it in the password manager as `k2`.
2. **Add it, keeping k1:** set `MFA_ENCRYPTION_KEYS` = `k2:<new hex>` (Production,
   `--sensitive`) and leave `MFA_ENCRYPTION_KEY` as it is. Redeploy. New enrollments now
   use k2, and existing secrets still read with k1.
3. **Move the existing secrets** (from a checkout of `main`, with both keys from the
   password manager and the production URL from `neonctl`):
   ```sh
   export DATABASE_URL="$(cd ~ && neonctl connection-string production --project-id lingering-waterfall-99928244 --role-name neondb_owner --database-name neondb --pooled)"
   export MFA_ENCRYPTION_KEY=… MFA_ENCRYPTION_KEYS=k2:…
   pnpm mfa:reencrypt
   pnpm mfa:reencrypt --apply
   unset DATABASE_URL MFA_ENCRYPTION_KEY MFA_ENCRYPTION_KEYS
   ```
   The first run is a dry run with counts per key; `--apply` writes. It prints counts
   only, never a secret or a user. Run it again: it should say "would move 0".
4. **Retire k1** only after step 3 says 0: remove `MFA_ENCRYPTION_KEY` and set
   `MFA_ENCRYPTION_KEYS` = `k2:…` alone. Redeploy. A secret still on a key that's no longer
   configured fails to decrypt, loudly, at that user's next sign-in.

The next rotation is the same with `k3` first: `MFA_ENCRYPTION_KEYS` = `k3:…,k2:…`.

## SAR alert intake

AvServ delivers team alerts (missed check-ins, Send Help, all-clears,
disregards) to `POST /api/sar/intake` (AvServ `sar_portal_intake.md`). Drills go
to a separate URL, `POST /api/sar/intake/drill` (AvServ's
`AVSERV_SAR_DRILL_SINK_URL`): each URL refuses the other kind with a permanent
`400 drill_on_live_intake` / `live_on_drill_intake` (logged as
`sar.intake.wrong_url`), so a misrouted drill can't reach a team as real. Both use
the same keys. Drills are stored with `drill = true`, shown as "(drill)" on the
team's Alerts page and kept off the map. Their team email goes only to the
drill team's drill logins, with "[DRILL]" first in the subject (plan 37 DR2). Both
nodes send each alert, so a team can receive it twice; the alerts page shows it
once ("delivered 2 times, one alert"). The endpoint stays up under the
maintenance switch.

- **Test messages** (`kind: "test"`, AvServ `sar_test_alert.md`; G2 item 3)
  arrive like any message, signed by a node, with `alertId` `test:<testId>`, no
  capability and no user or place. They're stored, accepted for a team that
  isn't active yet (the checklist runs before Approve), kept off the Alerts
  page, the map and every count, never emailed to members, and deleted 90 days
  after they arrive. The team's Alerts page shows them in **Test messages**
  while the team is under review, and the approvals row shows what each node
  reported (`sar_test_alerts`, deleted 90 days after staff sent the test).
- **Keys:** one secret per node. `AVSERV_SAR_INTAKE_KEYS` (Vercel Production,
  sensitive) is packed `keyId:secret,keyId:secret`. Generate each secret with
  `openssl rand -hex 32` (32+ characters is enforced). The node's `.env` gets the
  same pair as `AVSERV_SAR_PORTAL_INTAKE_KEY_ID` and
  `AVSERV_SAR_PORTAL_INTAKE_SECRET`. Redeploy after changing it.
- **Each key's node:** `AVSERV_SAR_INTAKE_KEY_NODES` (Vercel Production, not
  sensitive) is packed `keyId:node,keyId:node`, the node as AvServ sends it in
  `X-AvAI-Node` (`sarintake-avserv-2-1:avserv-2,sarintake-avserv-3-1:avserv-3`).
  Every key must have one, and a message signed with another node's key is
  refused `401 unknown_key` (AvServ, 2026-11-11). AvServ sends whatever key id
  the node's operator set, so the binding is written here, never read from the
  name. The production build fails if a key has no node.
- **Rotation:** add the new pair alongside the old, with its node in
  `AVSERV_SAR_INTAKE_KEY_NODES`, redeploy, switch the node, then remove the old
  pair and its node and redeploy again.
- **Payload key:** an alert's last position, planned route and Send Help note are stored
  sealed (plan 36 H4) under `SAR_PAYLOAD_KEYS` (Vercel Production, sensitive), packed
  `kid:hex` (`openssl rand -hex 32`; first entry `s1`). Without it intake answers
  `503 intake_not_configured` (AvServ retries) and reports `sar.intake.payload_keys_invalid`,
  and a production build with `AVSERV_SAR_INTAKE_KEYS` set fails in `check-service-key`.
  Rotation: "Key rotation".
- **Responses:** `200` stored. `409 duplicate` already stored (AvServ treats it as
  delivered). `401 unknown_key | bad_signature | stale_signature` (clock skew over
  5 minutes counts as stale). `400` bad payload or `Idempotency-Key` not equal to
  `messageId`. `404 unknown_team`. `413` body over 256 KB. AvServ retries `401`
  (skew or a key mid-rotation) and `429`, plus `503 intake_not_configured` (keys
  unset or malformed) and `500` (database); it doesn't retry the other 4xx, and
  pages. A run of `sar.intake.rejected` with `stale_signature` means a node's
  clock is off; with `unknown_key`, a key id that isn't in
  `AVSERV_SAR_INTAKE_KEYS`.
- **Details never refuse an alert:** a missing or malformed detail (fix, name,
  route, times, note) is stored as empty and logged as `sar.intake.fields_dropped`
  with the field names; only a broken envelope (ids, team, kind, node, sent time,
  drill flag) or a follow-up without `refersTo` is `400 invalid_payload`. A fix with
  no time shows "fix time unknown". A run of `fields_dropped` means AvServ's payload
  has drifted from the contract: tell AvServ.
- **Logs:** `sar.intake.rejected` (signature), `sar.intake.unknown_team`,
  `sar.intake.team_not_active` (an
  alert for a team that isn't approved or leaving: stored, but investigate the
  team sync), `sar.intake.failed` (database). `team_not_active`,
  `fields_dropped`, `failed` and unset keys (`sar.intake.not_configured`) also
  go to Sentry.
- **Member email** (`lib/sar/alert-notify.ts`): each alert, and each update
  (all-clear, retracted), emails the team's admins and dispatchers once: a notice
  with no name or location, linking to `/sar/<orgId>/alerts`. "Also send help"
  from a user who hadn't added the team says so. Drills and duplicate notices
  don't email. Whichever node's copy arrives first claims the email in
  `sar_alert_notifications` (one row per team, alert and kind) and sends it; the
  other copy doesn't. A send that fails stays owed (`status = failed`, the
  error in `last_error`, members already emailed in `delivered_user_ids`) and is
  retried, for the members who missed it, by the other node's copy when it
  arrives and by the cron `/api/cron/sar-alert-notify`, every minute. The cron
  waits 1, 5, 15, 60 and then 240 minutes after each failed attempt
  (`RETRY_DELAY_MINUTES`), so a few hours' email outage doesn't use up every
  try. An attempt that died mid-send is retried once its 6-minute lease is up.
  After 6 attempts, about five and a half hours after the first, it is
  `abandoned` and Sentry gets `sar.notify.abandoned`; a late
  retry of an alert that has since ended is `superseded` (the all-clear email
  tells the team). Every failed send is in Sentry (`email.sar_alert_notify.failed`).
  The alert itself is on the alerts page whatever happens to the email. To see
  what's owed:

  ```sql
  SELECT org_id, alert_id, kind, status, attempts, last_error, created_at
  FROM sar_alert_notifications WHERE status IN ('pending', 'failed', 'abandoned')
  ORDER BY created_at DESC;
  ```

  Retry now with
  `curl -H "Authorization: Bearer $CRON_SECRET" https://rmdig.ai/api/cron/sar-alert-notify`
  (an email still in its wait isn't retried early).
- **Alerts page:** team admins and dispatchers only. Each view is logged in
  `sar_alert_view_log` (who saw which alerts, and when).
- **Mark received:** sends an ack to each node that delivered the alert, and is
  recorded once any node accepts it. It means received only: it doesn't say the
  team is responding, and AvServ doesn't stop or delay anything because of it.
  Failed nodes are logged as `sar.ack.node_failed`.
- **Retention** (daily cron `/api/cron/sar-retention`, 09:30 UTC, `lib/sar/retention.ts`):
  24 hours after an alert ends (its all-clear or retraction), its position and
  planned route are removed from the stored payload (status stays); 90 days after
  it ends, the alert, its follow-ups and its ack are deleted. Alerts-page and map
  view logs are deleted after 12 months. An alert with no all-clear is kept and
  logged as `sar.retention.stale_open_alerts` once it's 30 days old: find out why
  AvServ never sent its follow-up. Run by hand with
  `curl -H "Authorization: Bearer $CRON_SECRET" https://rmdig.ai/api/cron/sar-retention`.

## SAR map: alerts layer

Team admins and dispatchers see a red layer on `/map` for each approved or
leaving team: the alerts AvAI sent to the team, read from **both** nodes
(`GET /v1/internal/sar-teams/<orgId>/alerts`, AvServ `sar_feeds.md`) with the
viewer named in `X-AvAI-Reader`. Both copies of one alert are merged into one item,
and any node's resolution wins.

- **Logging:** each view is written to `sar_map_view_log` (items and the nodes that
  answered) before the page renders; if that write fails, the page fails. AvServ
  logs its disclosure in its own `data_share_log`.
- **One node down:** the layer shows what the other returned, plus a notice naming
  the missing node. `sar.map.red_node_failed` is logged with the node's code.
- **Both down (or no nodes configured):** the layer says it couldn't load and points
  to the Alerts page and 911; nothing is logged as viewed.
  `sar.map.no_avserv_nodes` means neither `AVSERV_BASE_URL` nor
  `AVSERV_FAILOVER_BASE_URL` is set.
- **AvServ side:** the feed ships in AvServ plan 41 S3; the portal path needs to be on
  `svc-key-portal-1`'s allowlist. Until then each read fails and the layer shows the
  error state.
- **Orange (other emergencies in the area)** stays off until counsel decides.

## SAR org members

Org admins manage their own team at `/sar/<orgId>/members`: invite (by email,
role chosen), change a member's role, remove a member, leave, and revoke a
pending invitation.

- **Always at least one admin.** Demoting or removing the last admin, including
  yourself, is refused. Make someone else an admin first.
- **Every change is logged** in `org_membership_log` with the actor: `joined`
  (accepted an invitation), `role_changed`, `removed`, `left` and `invite_revoked`.
  The subject's email is snapshotted.
- **MFA:** with `MFA_ENFORCEMENT=admin_only`, SAR org admins must enroll, like
  rmdig staff.
- **The team's only admin is unreachable** (left the team, lost access): staff
  can make another member admin in SQL after verifying the request with the org
  out of band, and should record why:

```sql
UPDATE org_memberships SET role = 'admin' WHERE org_id = '<org>' AND user_id = '<user>';
INSERT INTO org_membership_log (org_id, action, subject_user_id, subject_email, to_role, actor_user_id)
  VALUES ('<org>', 'role_changed', '<user>', '<their email>', 'admin', '<your user id>');
```

## Reset a user's MFA

When a user has lost their authenticator **and** their recovery codes. (If they
still have recovery codes, have them sign in with one and re-enroll themselves —
no operator action needed.)

**Verify identity out-of-band first** — this clears their second factor:

```bash
DATABASE_URL=<prod-url> pnpm db:reset-mfa user@example.com
```

The script clears the TOTP secret + enrollment and drops their recovery codes
(exactly the self-service "disable MFA" path). The user re-enrolls at
`/settings/mfa/enroll` on next sign-in (and is nagged/required to per
`MFA_ENFORCEMENT`).

## Removing a SAR org

A SAR org is never deleted once it has history. Withdraw it from the approvals
queue instead (**Mark leaving**, then **Withdraw** once no node has check-outs
bound to it): AvServ stops routing to it and the record stays. The evidence
tables (`sar_org_status_log`, `sar_intake_messages`, `sar_alert_acks`,
`sar_alert_view_log`, `sar_map_view_log`, `org_membership_log`,
`sar_org_terms`, `sar_alert_notifications`, `sar_org_area_log`) reference `sar_orgs` with
`ON DELETE RESTRICT`, so `DELETE FROM sar_orgs` fails while any of it exists.
Those rows leave only through their own retention (`/api/cron/sar-retention`).
A pending application that never got anywhere is rejected, not deleted.

## Suspend / reactivate a SAR org

Use the approvals queue (`/admin/sar-approvals`) — it lists approved and
suspended orgs alongside pending ones:

- **Suspend** an approved org (optional reason) → status `suspended`; it stops
  appearing as an active org.
- **Reactivate** a suspended org → status `pending`, back into the review queue.

Both append to `sar_org_status_log` and are attributed to you, same as the review
decisions. Each emails the team's admins: suspended (AvAI doesn't offer the team
or send it alerts, including for check-outs already bound to it) or back under
review. The reason you write stays in the status log and is **not** emailed;
tell the team anything more yourself.

### A team with no admin

The members page won't remove or demote a team's last admin, but deleting an
account (data-deletion step 4) can still leave a team with none. The team's
pages then show a banner, and every SAR approver gets a daily email
(`/api/cron/sar-no-admin`, Sentry `sar.no_admin`) until it has one. Only an
admin can invite, so there is no page for this yet: promoting an existing member
is a production write (`UPDATE org_memberships SET role = 'admin' …`, logged in
`org_membership_log`) and needs the owner's OK each time. Otherwise decide what
happens to the team (suspend, mark leaving); what staff should do here is still
open (plan 33 §6.4). Before step 4 deletes a user, check
whether they're a team's only admin and arrange a successor first.

## Run a production migration

Vercel auto-deploys `main` on merge, so a PR that adds a migration must have it
applied to production **before** the merge — otherwise the new code deploys
against an old schema.

```bash
DATABASE_URL=<prod-url> pnpm db:migrate
```

`db:migrate` is idempotent (it skips already-applied migrations), so running it
again is safe. Confirm with `SELECT * FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 5;` if unsure what's applied.

Get the URL in its own step and check it before using it — a `$(...)` around a
command that fails (expired `neonctl auth`, a `pnpm dlx` install prompt) puts
garbage in `DATABASE_URL`. Run it from a checkout of the PR's branch:
`db:migrate` applies the migrations in the current directory, so the main
checkout on another branch silently skips the new one. The role is required
because the branch also has `ci_migration_reader` (the migration guard):

```bash
export DATABASE_URL="$(neonctl connection-string production --project-id lingering-waterfall-99928244 \
  --role-name neondb_owner --database-name neondb --pooled)"
case "$DATABASE_URL" in *ep-crimson-thunder-aqloj3r3-pooler*) pnpm db:migrate;; *) echo "WRONG URL, not migrating";; esac
# A new table or column: re-grant portal_reader ("Read-only production access").
case "$DATABASE_URL" in *ep-crimson-thunder-aqloj3r3-pooler*) psql "$DATABASE_URL" -f scripts/sql/portal-reader-grants.sql;; esac
unset DATABASE_URL
```

Without psql, paste the grants file into the Neon console SQL editor instead.

After the PR merges, migrate `preview-seed` too ("Preview deployments" →
Housekeeping).

## Migration guard

The CI job **"Migrations applied to production"** (`pnpm migrations:check-prod`,
`lib/db/migration-guard.ts`) fails a main-targeted PR when:

- the branch has a migration production hasn't applied yet → apply it (above),
  then click **Re-run** on the job; or
- a migration is unapplied but **older** than production's latest, which
  `db:migrate` would skip forever (crossed migration branches) → regenerate it
  on top of main.

It warns (doesn't fail) when production has a migration the branch doesn't know:
usually another PR's, applied first — rebase. A PR that doesn't touch
`lib/db/migrations/` passes with a notice if the secret is missing; one that does
fails until the secret exists. An unreachable database fails, never passes.

**One-time setup:**

1. In the Neon SQL editor, on the **production** branch, as the owner role,
   create a role that can only read Drizzle's migration table (pick a long
   random password):
   ```sql
   CREATE ROLE ci_migration_reader WITH LOGIN PASSWORD '<long random password>';
   GRANT USAGE ON SCHEMA drizzle TO ci_migration_reader;
   GRANT SELECT ON drizzle.__drizzle_migrations TO ci_migration_reader;
   ```
   It cannot read user tables or write anything (verified: `permission denied`).
2. Build its connection string from the production one (same host and
   database, `sslmode=require`), swapping in `ci_migration_reader` and its
   password.
3. GitHub → Settings → Secrets and variables → Actions → **New repository
   secret** `PROD_MIGRATIONS_READ_URL` = that string.
4. GitHub → Settings → Branches → the `main` rule → **Require status checks**
   → add **Migrations applied to production**. Without this the job is red but
   the merge button still works.

This is the only CI job that touches production, and only with that read-only
role; E2E never does (`E2E_ALLOW_DB`).

## Volunteer sign-ups (`/collection_signup`)

News coverage links `rmdig.ai/collection_signup`, so the path is frozen: never
rename it, move it, redirect it, or put it behind sign-in. Each sign-up is
emailed to every `rmdig_admin` (subject "Snowpack volunteer sign-up: <name>")
and the portal keeps no copy, so the email is the record. Reply to the
applicant from your own mailbox. If no admin email goes out (no `rmdig_admin`,
Resend down), the applicant sees an error and Sentry gets
`email.collection_signup.failed` or `collection_signup.no_admins`. Limits: 5
per hour per IP, 3 per day per address. The privacy policy promises deletion on
request: see step 4 of "Data-deletion requests".

## Data-deletion requests (Colorado Privacy Act)

Confirmed requests arrive by email to every `rmdig_admin` (the requester proved
control of the address via the `/account/delete` confirmation link). The CPA
clock is **45 days from `confirmed_at`**. Precise geolocation is sensitive data
under the CPA — treat every request as covering it.

1. **Find the request** (queue = everything confirmed but not completed):

   ```sql
   SELECT id, email, confirmed_at FROM deletion_requests
   WHERE status = 'confirmed' ORDER BY confirmed_at;
   ```

   Work the steps **in this order**. Step 2 needs the portal user row (it holds
   the linked AvAI account id) and AvServ's account email (erasure leaves a
   tombstone with no email), so ids and teams are gathered before anything is
   deleted.

2. **SAR teams that received the data.** **Admin → Deletion requests**
   (`/admin/deletion-requests`, rmdig admins) lists the confirmed queue with each
   request's days left. For a request, "Teams that received data" reads AvServ's
   `data_share_log` from both nodes (`GET /v1/internal/data-share-log`) and lists
   each team, what it received (name, location, route, note) and when; drill
   traffic is skipped. The account id fills in when the email matches a portal
   user linked to AvAI. Otherwise **Find AvAI accounts for this email** asks both
   nodes (`POST /v1/internal/accounts/lookup`, logged on AvServ with you as the
   reader) and lists every account carrying the address; **Use** fills one in. Only
   a *login* match is verified; an *app* email isn't, and several accounts can
   carry one, so confirm the requester controls each account before deleting it. **Incomplete** (a node
   didn't answer) means teams may be missing: look up again before relying on it.
   Tell each listed team to delete what it received [COUNSEL: notice wording], and
   note the teams in the completion note. Needs AvServ's `sar_feed` and `account_lookup` route
   groups on `svc-key-portal-1`; rows past AvServ's retention period are already gone.
   The CPA clock is also watched daily (`/api/cron/deletion-clock`, 16:00 UTC,
   `lib/deletion/clock.ts`): a confirmed request 30 or more days old and not
   completed is a Sentry warning (`deletion.clock.warning`) and an email to
   every `rmdig_admin`; at 40 days it's a Sentry error
   (`deletion.clock.escalated`). It repeats daily until the request is marked
   completed.
   Write down every AvAI account id the requester controls before going on.

3. **AvServ data.** Erase each AvAI account. **From the portal** (when the
   erasure key is installed: AvServ `account_erasure.md`, kid
   `svc-key-portal-erasure`): on the request's card, **Erase in AvServ**.
   Needs two-factor and a recent login.
   - If the card warns that the account is a team's **only admin**, add another
     admin to that team first when you can. The warning never blocks: the
     45-day deadline comes first, and the daily no-admin email follows up.
   - Enter the account id, then **Check every node**. **Erase** is offered only
     when every node answers *erasable* or *already erased*. A node that's
     unreachable, doesn't have the account yet, or has a live item blocks it.
   - Type the id again and **Erase this account**. It goes to the primary node
     only, then every node's record is read back. Paste the summary it shows
     into the completion note.
   - **The portal's copies** (plan 33 §6.9, F6): once every node reports the
     account erased, the portal reads every node's share log and deletes its
     own copies of the account's alerts (`sar_intake_messages`, with their
     acks and team-email records), at every team, drill teams included, and
     every team's approval decisions on the account's acceptances
     (`sar_approval_decisions`, found from the `approval_request` rows its
     Approvals views logged; owner, 2026-11-12). A decision on an acceptance
     no team viewed in the log's 365 days isn't found. The
     note's **Portal:** line says how many went. If a node's log didn't answer,
     the line says so: **Read erasure status on every node** again later to finish (it's safe to
     repeat). While the erasure is *held* behind a live item, nothing here is
     deleted, because a team may still be working that alert.
   - **Stopped** (`email_mismatch`, `account_newer_than_request`) means this
     account isn't the requester's, or is newer than the request. Nothing was
     erased and AvServ paged. Don't retry: review which account the request
     covers.
   - **No answer** means it may or may not have run. The page reads every node
     instead of re-sending; use **Read erasure status on every node** later.
     Never erase again on the other node by hand.
   - Limits: 5 erasures a day in the portal, and 5 per node per day on AvServ
     (`erasure_rate_limited`). Erasures from the CLI below don't count.

   **By hand** (no erasure key, or the portal is down), with AvServ's operator
   CLI (AvServ runbook "Account erasure (CPA deletion requests)", since
   `v1.5.0-rc53`), on the nodes, from the AvServ deploy directory:

   ```sh
   # a. dry run on EVERY node: "nothing blocks erasure", or the live safety items
   docker compose exec api /avserv account erase --account <ACCOUNT_ID> --dry-run
   # b. erase on ONE node (it replicates); the request id is deletion_requests.id
   docker compose exec api /avserv account erase --account <ACCOUNT_ID> --request-ref <DELETION_REQUEST_ID>
   # c. confirm on EVERY node within a few minutes
   docker compose exec api /avserv account erasure-status --account <ACCOUNT_ID>
   ```

   A dry run that lists a live item (an open or alerted check-out, an active
   Send Help, a live incident, a SAR message in flight) means **wait**: never
   close a safety item to unblock an erasure. Ask the user to check in, and
   note the wait on the request; the 45 days keep running. A node whose status
   says "not erased" is holding the erasure behind a live item and applies it
   on its own once that item closes; re-check it. Copy each node's audit record
   (`originNode`, per-table counts) into the completion note.

4. **Portal data.** If a `users` row matches the email, delete it — sessions,
   accounts, MFA rows, memberships, tokens and `account_security_events` cascade. Caveat: rows the user
   *created* for org-shaped entities (`sar_orgs.created_by_user_id`,
   `advertiser_accounts.created_by_user_id`, invitation `created_by_user_id`)
   have plain FKs and will block the delete. If they own such rows, transfer
   them before deleting the user: for a SAR org, point
   `sar_orgs.created_by_user_id` at another of the org's admins (or a staff
   account) and remove the user's membership. **Never delete a SAR org row** to
   get past this: its status log, alerts, acks, view logs, membership log and
   terms are evidence and reference it `ON DELETE RESTRICT`, so the delete fails
   (see "Removing a SAR org").

   **Volunteer sign-ups** (`/collection_signup`) are never in the DB; each is an
   email to every `rmdig_admin` ("Snowpack volunteer sign-up: <name>"). Search
   the admin mailboxes for the requester's address and delete any matches.

5. **Record completion** so the queue stays truthful: on
   `/admin/deletion-requests`, **Mark completed** with a note of what was
   erased, where (the AvServ nodes and counts from step 3), and which teams
   were told (at least 10 characters). It sets
   `completed_at`, appends your email and the time to the note, and takes the
   request off the queue. Only a confirmed request can be completed.

6. **Reply to the requester** from the support mailbox confirming completion.
   The reply must go out within the 45-day window even if the answer is "we
   held no data for this address."

## Flip MFA enforcement at public launch

`MFA_ENFORCEMENT` (`optional` | `admin_only` | `all`) is a Vercel env var, not
code. Today it's `admin_only` (staff must have MFA; everyone else is nagged). At
public launch, set it to `all` in **Vercel → Production env**, then redeploy
(re-deploy the latest production build so the new value is picked up). Staff
already require MFA regardless.

## Database backups

Two independent mechanisms, different failure domains:

1. **Neon point-in-time restore** (managed, always on). The history window on
   project `lingering-waterfall-99928244` is **6 hours** (owner, 2026-10-18; the
   current plan's limit). Restore = create a branch from a timestamp in the Neon
   console. A mistake found later than 6 hours falls back to the nightly dump
   below, which can lose up to a day. So run a production migration when you
   can check production within a few hours of it, not last thing at night.
2. **Nightly encrypted dump to Cloudflare R2** —
   [.github/workflows/db-backup.yml](../.github/workflows/db-backup.yml),
   09:00 UTC. `pg_dump -Fc` → `age`-encrypt → upload to
   `r2://<bucket>/portal-db/`. Retention 30 days (disclosed in `/privacy`);
   the bucket lifecycle rule is the primary expiry, the workflow prune step is
   backup.

**One-time setup** (workflow skips, green, until this is done):

1. Generate an age keypair locally: `age-keygen -o portal-backup.key`. Store
   the **private key** in the password manager (and nowhere else — not GitHub,
   not R2). The public key (`age1…`) is not sensitive.
2. Cloudflare → R2: create bucket `rmdig-portal-backups`; add a lifecycle rule
   deleting objects under `portal-db/` after 30 days; create an R2 API token
   scoped to that bucket (Object Read & Write).
3. GitHub repo → Settings → Secrets and variables → Actions:
   - Secrets: `PROD_DATABASE_URL` (pinned prod Neon URL via
     `neonctl connection-string` — see "Connecting to production"),
     `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
   - Variables: `AGE_PUBLIC_KEY` (the `age1…` string),
     `R2_BACKUP_BUCKET=rmdig-portal-backups`, and finally
     `DB_BACKUPS_ENABLED=1` to arm the schedule.
4. **Dead-man check.** In healthchecks.io, create a check `portal-db-backup`:
   period 1 day, grace 3 hours, alerting the same place as the AvServ node
   checks. Add its ping URL as the repo secret `BACKUP_HEARTBEAT_URL`. Every
   successful run pings it, and a failed run pings `/fail`. A run that never
   happens (the variable unset, the schedule disabled) is caught when the day
   passes without a ping. GitHub's failure email can't catch that. The workflow
   fails if the secret is missing.
5. Run the workflow once by hand (Actions → db-backup → Run workflow) and
   confirm an object lands in the bucket and the check turns green.

**Restore drill** (quarterly — an untested backup is a hope, not a backup):

Last run: 2026-10-11, passed (`avserv-ops` `docs/drills/log.md`).

1. Download the newest `portal-db/*.dump.age` from R2.
2. Decrypt it in a temporary directory, and `cd ~` before step 3 (a shell left in a
   deleted directory breaks `neonctl`):
   `age -d -i ~/.secrets/portal-backup.key -o portal.dump portal-<stamp>.dump.age`
3. Create a scratch Neon branch off `production` (`neonctl branches create
   --name restore-drill-<date> --parent production`), and **empty it**, so every
   row afterwards came from the dump rather than the branch copy. Check that the
   URL is the scratch endpoint, never `ep-crimson-thunder`, before running:
   `DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
4. `pg_restore -d "<scratch branch URL>" --no-owner portal.dump`. Two errors are
   expected and harmless: `ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin`, a
   grant on Neon's own platform role that our role isn't allowed to make.
   Anything else is a real failure.
5. Compare exact row counts for every table against production (read-only).
   They match, except `drizzle.__drizzle_migrations` when a migration shipped
   after the dump.
6. Run `pnpm db:migrate` against the scratch branch, as a real restore must,
   then boot the app on it (`DATABASE_URL=<scratch> CI=true pnpm build && pnpm
   start`) and check `/readyz` reports `ready`.
7. Delete the scratch branch and the decrypted dump. Record the result in the
   drill log.

If a nightly run fails, GitHub emails the repo owner — treat a red `db-backup`
run as an incident, not noise: the second mechanism existing is the point.

**Password-reset note:** rotating `PROD_DATABASE_URL` (Neon password reset)
must be mirrored into this GitHub secret in the same sitting, or backups break
silently at the next 09:00 UTC run. This secret takes the **non-pooled** URL
(host without `-pooler`): `pg_dump` should not go through the pooler.

## Rotating the database password

The `neondb_owner` password lives in several places; a reset breaks every one
not updated in the same sitting.

1. Neon console → Roles → `neondb_owner` → Reset password. Copy the **connection
   string** form (not the `psql '…'` form).
2. Vercel → Settings → Environment Variables → **`DATABASE_URL`** (Production):
   paste the **pooled** URL (host with `-pooler`), bare — no quotes, no `psql`.
3. GitHub secret `PROD_DATABASE_URL` (backups): the **non-pooled** URL.
4. Any `.env.local` that uses it.
5. Check the key name before redeploying — `vercel env ls production` must list
   `DATABASE_URL` exactly. **2026-10-01/02:** it was saved as `DATABSE_URL`, every
   server route returned 500 for ~20 h, and the log said
   `DATABASE_URL: … received undefined`.
6. Redeploy, then verify `/healthz`, one public page, and a real sign-in.

`PROD_MIGRATIONS_READ_URL` uses its own role (`ci_migration_reader`) and is not
affected.

## Drill teams

RMDig's own test teams (plan 37; AvServ plan 66), for exercising the SAR path
live without a real team. Managed on `/admin/sar-drill` by an `rmdig_admin`.
They're never in the approvals queue and never approved: the review action
refuses them.

1. **Register** it (**Register a drill team**). The name must contain "drill".
   Verify your own drill phone: every drill team may use the same number (the
   one-number-per-team rule applies to real teams only; owner, 2026-11-13).
   The area starts as a 1 km circle on the Colorado State Capitol (owner,
   2026-11-09). If a real team's area covers that, registration refuses it:
   move it to another public spot nearby where no one starts a trip, and tell
   the owner where.
2. **Add a drill login** with the admin role, at a drill address
   (`you+drill1@rmdig.ai`). It's emailed "[DRILL] Set your password" with a
   link (60 minutes; after that, **Forgot password** on the address). Its drill
   AvServ account is made when you add it. If the form says the address already
   has a real AvAI account, use another drill address (`you+drill2@rmdig.ai`) and
   tell AvServ. Sign in as it once to set the password and two-factor.
3. **Terms:** as the drill login, write the team's terms on its Terms tab,
   saying it isn't a real team. Publish them from `/admin/sar-terms` as usual.
4. **Activate drill team.** It takes both `rmdig_admin` and
   `rmdig_sar_approver`, and is logged as "drill org activated by the
   operator; not an independent review". It needs an admin drill login first.
   The sync sends `drill: true`, and holds the team ("Waiting for drill support
   on every node") until both nodes report sync revision 3. The AvServ lines on
   the card show each node.

**Drill test alert** (AvServ plan 66 R1; `sar_test_alert.md`): **Send test
alert** on the team's card asks every node to send the test with `drill: true`.
It proves each node's test route, the portal's drill intake and the drill
email; it isn't checklist item 3 and decides nothing. Each node sends its
message to the portal's drill intake (`/api/sar/intake/drill`, AvServ's
`AVSERV_SAR_DRILL_SINK_URL`) and its email, with a six-digit code, to the drill
inbox (`AVSERV_SAR_DRILL_SINK_EMAIL` on each node; never a team address).
Expect **Portal (drill intake): delivered** and **Email (drill inbox):
accepted** per node. Then, as a drill login, open the team's **Alerts** page,
**Mark received** each node's message and enter each node's code; the card
here shows "✓ marked received" and "✓ code entered". First passed on
production 2026-11-12 (AvServ #503). AvServ allows 3 tests per team per node an
hour, and the portal one a minute. Tell AvServ when you've sent one: they read
both nodes' logs for both channels.

**Drill users** (plan 37 P7) are drill accounts with no team, for linking the
DRILL build of AvAI. Add one under **Drill users** on the same page; it is made
like a drill login, with its own drill AvServ account. Use a drill user, never a
team's only drill login, for the erasure drill.

**Suspend** and **Move back to pending** are on the same card. **Suspend…**
opens a confirm first: after **Activate drill team** the page reloads with it in
the same spot, and on 2026-11-11 a stray click there suspended the team (#216).
A suspended team comes back with **Move back to pending**, which sends AvServ
nothing, then **Activate drill team**, which sends the next revision as
`approved`. Check the card shows that revision synced on both nodes. A drill team or login can
never become real, and a real one can never become a drill one: the database
refuses it.

## SAR proof documents

Proof-of-status documents (county SAR registrations, 501(c)(3) letters) and
proofs of authority (governing-body resolutions, sheriff's letters, ski areas'
consent letters; AvServ plan 81 D3) live in a **private** Vercel Blob store.
Nothing links to them directly. Staff open one from the approvals queue ("View
document"), which goes through `/admin/sar-approvals/proof/<orgId>`, with
`?doc=authority` for the proof of authority. That route checks the staff role,
streams the file with `Cache-Control: private, no-store`, and logs
`sar.proof.viewed` with which document. Anyone else gets a 404.

**One-time switch to a private store (before merging the PR that adds this):**
1. Create the store: Vercel → Storage → Create → Blob → access **Private**, or
   `vercel blob create-store rmdig-sar-proofs --access private`.
2. Connect it to `rmdig-portal` for **Production only**, in place of the current
   public store. Disconnect the old one first, so `BLOB_STORE_ID` now names the
   private store. Blob privacy is per store, and proof documents are the only
   thing in Blob.
3. Redeploy, then submit a test SAR application with a PDF, open it from the
   approvals queue, and reject the test org.

**Legacy documents:** anything uploaded before the switch lives in the old public
store, and the route still reads those by their public URL. Leave the old store in
place until no pending, approved or suspended org still points at it:

```sql
SELECT id, name FROM sar_orgs WHERE proof_doc_url LIKE '%.public.blob.vercel-storage.com%';
```

Once that returns nothing you still need, delete the old store.

**Retention (AvServ plan 81 P5).** The daily `sar_proof_retention` job
([lib/sar/proof-retention.ts](../lib/sar/proof-retention.ts)) deletes both files
1 year after a rejection, and 3 years after an approved team's Agreement ends,
which is when staff withdraw it. A suspension doesn't start the clock. The clock
is the latest `sar_org_status_log` row into the current status. Each deleted
file gets a `sar_proof_deletions` row (append-only). The org's URLs are cleared
and `proof_deleted_at` set; the org row and its history stay. An org under an
open retention hold is skipped ("Legal holds" below).

- **A delete fails:** the job counts it on the org
  (`proof_delete_failing_since`, `proof_delete_failures`), logs
  `sar.proof_retention.delete_failed` and retries the next day. After 3 days of
  failing it pages (`sar.proof_retention.delete_failing`). A legacy public-store
  file may be out of reach of the store credentials: delete it by hand in the
  old store, then let the next run clear the row (deleting a file that's already
  gone succeeds).
- **`sar.proof_retention.no_clock`:** a rejected or withdrawn org has no
  status-log row for its status, so its clock can't be placed. Find out why, and
  decide by hand; the job won't guess.
- **`sar.proof_retention.record_failed`:** the files went but the database
  write failed. The next run repeats the (now no-op) delete and writes the
  record.
- **A document replaced on resubmission:** migration 0052's trigger on
  `sar_orgs` records the old file in `sar_replaced_proof_files` whenever a URL
  changes to another. The same daily run deletes it (reason `replaced`, its
  clock the replacement), unless the org is under a retention hold. Failures
  count on that row and page after 3 days
  (`sar.proof_retention.replaced_delete_failing`), as above. Files replaced
  before 0052 weren't recorded and are still in Blob.

## Preview deployments

Every PR gets a Vercel preview you can sign in to. Previews hold **no real user
data** and never reach the live AvServ:

- **Database:** a separate Neon project, `rmdig-portal-preview`, not a branch of
  production. (Neon's Vercel integration can only fork preview branches from the
  default branch, which here is production, so every preview would carry copies
  of real users.) It has two branches: `preview-seed` (schema plus the test
  personas) and its child `preview`, which every preview deployment shares.
- **Migrations:** the `vercel-build` script runs `scripts/migrate-preview.ts`
  before `next build`. On a preview it applies the PR's migrations to `preview`;
  in production it does nothing (production is still migrated by hand before
  merge, see "Run a production migration"). It refuses the production endpoint.
- **AvServ:** `mock://localhost`. The `+restricted` persona gets one active
  restriction from the mock.
- **Email:** logged as `email.<kind>.preview_logged` (recipient and subject,
  never the body), not sent. To get a real email on a preview, add your address
  to `PREVIEW_EMAIL_RECIPIENTS`; an email is sent only if every recipient is listed.
- **Startup check:** on `VERCEL_ENV=preview`, the server refuses to boot if
  `DATABASE_URL` is the production endpoint or `AVSERV_BASE_URL` isn't `mock://`.
- **Sign-in:** email and password with a persona. Google sign-in doesn't work on
  previews (each preview URL would need its own registered redirect URI).

### One-time setup

1. **Neon:** create the project `rmdig-portal-preview` (same region as
   production). Rename its default branch to `preview-seed`. Copy its
   **non-pooled** connection string.
2. **Migrate and seed `preview-seed`** from a local checkout of `main`:
   ```bash
   SEED=$(neonctl connection-string preview-seed --project-id <preview project id>)
   DATABASE_URL="$SEED" pnpm db:migrate
   read -rs -p "Preview seed password: " PW; echo   # 16+ chars, from the password manager
   PREVIEW_SEED_DATABASE_URL="$SEED" PREVIEW_SEED_PASSWORD="$PW" \
     pnpm db:seed-preview you@example.com --admin you@work.example; unset PW
   ```
   The prompt keeps the password out of shell history. A literal value in the
   command is used as-is: on 2026-10-02 a placeholder became the real password
   and the accounts had to be deleted and re-seeded.
   This creates five personas on your address with plus tags: `+admin`
   (`rmdig_admin`), `+user`, `+sar`, `+advertiser` (admin of a test advertiser)
   and `+restricted`. All share that password and are email-verified. Re-running
   is safe.

   It also seeds the **demo world** (`lib/preview-demo.ts`) for showcasing and
   testing, with fixed ids so re-runs add nothing:
   - **Demo Search & Rescue** and **Demo Ski Patrol** (both "sample, not a real
     team"), approved with service areas around Breckenridge and Copper, published
     terms, and `+sar` as admin. The patrol is due for re-verification in 20 days.
   - **Three alerts** to the demo team: an open missed check-in delivered by both
     nodes (ready to "Mark received"), a Send Help resolved two days ago (position
     already removed), and an "Also send help" from a user in the area, retracted
     and marked received. The mock AvServ feed answers from these, so `/map` shows
     them as the red layer (`lib/avserv/sar-feeds-mock.ts`).
   - **Demo Outfitters**, a sample advertiser with ads approved, pending and
     rejected, and `+advertiser` as admin.
   - A **confirmed deletion request** (`former-user@example.com`) 30 days into
     its 45.

   The demo world exists **only** on previews (separate database, mock AvServ).
   Never create sample teams or advertisers in production: a sample team could be
   offered to real users as one that will be alerted. Each `--admin <address>` adds one more
   `rmdig_admin` account, so you can sign in to previews as yourself. It's a
   separate preview account, not your production one, and it uses the same
   seed password. To add it later, seed both `preview-seed` and `preview`, or
   seed `preview-seed` and then reset `preview` from it.
3. **Neon:** create the branch `preview` from `preview-seed`. Copy its **pooled**
   and **non-pooled** connection strings.
4. **Vercel → Storage → the Neon database → Projects: disconnect it from
   `rmdig-portal`** (done 2026-10-08; "Connecting to production" says why).
   Restricting its Allowed Environments instead didn't hold, and re-created
   variables that overrode the pinned `DATABASE_URL`. Disconnecting removes every
   integration variable: check `vercel env ls production` still lists the
   hand-pinned `DATABASE_URL`, and re-pin it if not. Keep the **Blob store**
   connected but **Production** only, or previews upload SAR proofs into the
   production store. Then delete the production project's `preview/*` branches
   (`neonctl branches delete <name> --project-id lingering-waterfall-99928244`);
   each one is a copy of production.
5. **Vercel → Settings → Environment Variables**, scoped to **Preview only**, with
   values different from production:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `preview` branch, pooled |
   | `DATABASE_URL_UNPOOLED` | `preview` branch, non-pooled |
   | `NEXTAUTH_SECRET` | new: `openssl rand -hex 32` |
   | `MFA_ENCRYPTION_KEY` | new: `openssl rand -hex 32` |
   | `AVSERV_BASE_URL` | `mock://localhost` |
   | `MFA_ENFORCEMENT` | `optional` (each reset of `preview` would otherwise force the admin persona to enroll again) |
   | `PREVIEW_EMAIL_RECIPIENTS` | empty, or your own address while testing a template |

   From the CLI, pipe the value in and pass the git branch and sensitivity
   explicitly, or the prompts swallow the piped value and nothing is added:
   `printf '%s' "$VALUE" | vercel env add NAME preview "" --sensitive --yes`.
   The `""` (all preview branches) is for Preview only; never pass it for Production.

   Do **not** add `AVSERV_SERVICE_JWT_SIGNING_KEY_B64` or `AVSERV_FAILOVER_BASE_URL`
   to Preview. For SAR proof uploads on previews, connect a second Vercel Blob
   store to the Preview environment only.
6. Push any commit to an open PR and sign in to its preview as `you+admin@…`.

### Housekeeping

- `preview` is shared, so an abandoned PR's migration stays on it. When previews
  drift (a migration error in the build log, or stale data), go to the Neon console,
  then `preview` → **Reset from parent**. The next preview build re-applies the
  open PR's migrations.
- After a migration merges to `main`, migrate `preview-seed` too, from a checkout
  that has the migration, so resets start current. It was skipped for 0015–0024,
  and the seed then failed on the missing SAR approver role (2026-10-08):
  ```bash
  SEED="$(neonctl connection-string preview-seed --project-id icy-sunset-60687550 \
    --org-id org-spring-grass-18611209)"
  DATABASE_URL="${SEED:?}" pnpm db:migrate; unset SEED
  ```
- `vercel-dev` (the CI E2E parent) is a separate matter: it's still a branch of
  production, used only by CI. CI forks it and migrates the fork on every run
  (`ci.yml` "Apply migrations"), so a stale `vercel-dev` is harmless. **Never
  reset `vercel-dev` from production**: that copies every production user into
  it, and from there into every CI run. As of 2026-10-18 it holds only the
  owner's own row, from its last reset on 2026-07-25.

## Portal maintenance switch

For planned work that takes the signed-in portal down (a database upgrade, a
risky migration). While it's on, every portal route (sign-in, `/settings`,
`/admin`, `/sar`, `/advertiser`…) answers a static **503 "down for
maintenance"** page with `Retry-After`. These stay up throughout: the public
site and store gates (`/`, `/privacy`, `/terms`, `/sms`, `/alerts`, `/support`,
`/account/delete`, …) and `/healthz` / `/readyz`. The switch needs no database
and no redeploy.

**One-time setup:** Vercel → Storage → create a **Global Config** (formerly Edge
Config) store and connect it to `rmdig-portal` for **Production** only. That sets
`GLOBAL_CONFIG` (older stores set `EDGE_CONFIG`; either works). Redeploy once so
the middleware sees the variable.

**Turn it on:** in the store, set the key `portalMaintenance`:

```json
{ "enabled": true, "message": "We're upgrading the database.", "endsAt": "2026-10-04T08:30:00Z" }
```

- `message` (optional, ≤ 300 characters) is public copy: no internal detail,
  and none of the forbidden claims (CLAUDE.md §0).
- `endsAt` (optional, ISO 8601 with offset) is shown in Mountain time and sets
  `Retry-After`.
- It takes effect within about 30 seconds (each Edge instance caches the value).

**Turn it off:** set `"enabled": false` (or delete the key).

**Fails open:** if the store can't be read, or the value doesn't match the shape
above, the portal stays up and the middleware logs
`maintenance.switch_unreadable` / `maintenance.switch_invalid`. So check that a
switch-on actually took: `curl -s -o /dev/null -w '%{http_code}' https://rmdig.ai/settings`
must print `503`.

**Reads:** the switch is read only for portal routes, at most once per 30 s per
Edge instance, to stay inside the Hobby plan's included reads (100k a month).

## Participation Agreement

A team accepts the SAR Team Participation Agreement in the portal (AvServ plan
81 §4) before staff approve it. The text lives in the repo
([lib/sar/participation-agreement/published.ts](../lib/sar/participation-agreement/published.ts)),
`null` until counsel's text lands (plan 81 P7).

- **Accepting:** an admin of the team, signed in within the last 10 minutes,
  opens **Agreement** on the team's pages. They read the text with Schedule A
  filled in from the team's details as they stand, type their name and title,
  and tick the box. The portal records the version, Schedule A as shown and the
  sha256 of the whole text shown, in `sar_agreement_acceptances` (append-only).
  If the text or the team's details changed after the page was shown, the
  acceptance is refused and the page shows the new text.
- **Later changes to the team's details** (approval mode, limit, alert kinds,
  mailbox) don't need a new acceptance (owner, 2026-12-18): the acceptance
  keeps Schedule A as it was.
- **Approve** (checklist item 5) needs an acceptance of the current version.
  **Reactivate** puts a suspended team back under review, so it goes live again
  only through Approve. **Drill teams** aren't gated: "Activate drill team"
  doesn't check it, though a drill admin can accept to try the page.
- **A new version:** raise `version` in `published.ts` with counsel's new text.
  Every admin of a team taking part (approved, leaving or suspended) then sees
  a notice on the team's pages, and the daily `sar_agreement_check` job pages
  staff (`sar.agreement.not_reaccepted`) with each team that hasn't accepted
  it. Nothing else changes: what happens to a team that doesn't accept is
  counsel's question.

## Legal holds

A legal hold keeps a SAR org's data that the portal would otherwise delete
(AvServ plan 81 D4). Set one only when counsel or a legal request asks for it.
**rmdig_admin** only: `/admin/sar-legal-holds` ("Legal holds" on `/admin`).
There are two kinds, set and released on their own:

- **Retention hold:** no scheduled deletion for that org. The proof documents
  stay past their date (`sar.proof_retention.held`), and the SAR alert
  retention job leaves its positions, alert copies, acks, test alerts and view
  logs. The job logs what the holds kept (`sar.retention.held_skipped`).
- **Erasure hold:** when a user's deletion request reaches the portal's copies,
  that team's copies are kept, not deleted (`deletion.intake_copies.held`).
  The completion note says "KEPT under an erasure hold:" with the team and the
  counts, so the request's record shows what was kept and why. Each kept alert
  and approval request is also recorded in `sar_erasure_held_copies`, and the
  hold's row on the page says how many requests it's keeping copies for. Tell
  counsel: the user's request was otherwise carried out.

Each hold records its reason, who set it and when. Releasing one needs a reason
too. A hold is never edited or deleted (the database refuses), and only one of
each kind can be open per org. After a release, scheduled deletion catches up
on its next run. Releasing an erasure hold deletes what it kept for every
deletion request, completed or not, in the same transaction as the release:
the hold can't end with the copies still here. The confirmation says how many
requests and copies went, and each `sar_erasure_held_copies` row gets its
`deleted_at`.

Every Monday the `sar_legal_hold_digest` job emails every rmdig admin the open
holds, so a forgotten one shows up. It sends nothing when none is open, and
pages if there's no admin to send to.

## Announcements

Banners on signed-in portal pages: `/admin/announcements` (**rmdig_admin only**).

- **Write:** message (≤ 300 characters), type (Information / Maintenance /
  Incident), one or more audiences, optional start and end in **Mountain time**.
  The form previews the banner as you type.
- **Audiences overlap:** Everyone signed in, Regular users (no SAR, advertiser or
  staff role), SAR organization members, SAR organization admins (the `admin`
  role in any SAR org; also counted as members), Advertisers, rmdig staff. A
  viewer sees an announcement if they're in any of its audiences. Banners show
  on the next portal visit; nothing is emailed.
- **Public copy:** the server refuses the forbidden claims (CLAUDE.md §0:
  "always", "real-time", "24/7"…). Write what's happening and when, nothing
  internal.
- **Preview as:** shows the banners a regular user, SAR member, advertiser or
  staff member sees right now. It renders banners only: no one's data, no
  permission change.
- **End now** stops one early. Creating and ending are recorded in
  `announcement_log` with who did it.
- Announcements live in the portal database, so they can't announce the
  database being down. For that, use the maintenance switch (above) and the
  status page.

## Scheduled jobs and Sentry monitors

`vercel.json` schedules every cron, and `lib/cron/jobs.ts` names each one's
Sentry cron monitor (a unit test keeps the two in step). Each is daily or, on
Vercel Pro (plan 33 9.11), every N minutes (`lib/cron/schedule.ts` reads only
those two shapes). A daily run may be up to 90 minutes late before the watch
or its monitor calls it missed; an every-N-minutes run, two runs (at least 5
minutes).

| Route | UTC | Monitor | Does |
|---|---|---|---|
| `/api/cron/sar-alert-notify` | every minute | `portal-sar-alert-notify` | retries owed SAR team emails, each after its wait |
| `/api/cron/sar-node-check` | every 5 minutes | `portal-sar-node-check` | sends a team again to a node that doesn't hold it; reads every active team's view on each node (`lib/sar/node-check.ts`) |
| `/api/cron/sar-approval-notify` | every 5 minutes | `portal-sar-approval-notify` | emails a confirm-first team's admins when someone new waits for approval (`lib/sar/approval-notify.ts`) |
| `/api/cron/security-notices` | every 10 minutes | `portal-security-notices` | opt-in security notices for changes made on the phones |
| `/api/cron/sar-retention` | 09:30 | `portal-sar-retention` | SAR alert retention |
| `/api/cron/expired-rows` | 10:00 | `portal-expired-rows` | deletes expired sessions, reset and verification tokens, unconfirmed deletion requests, unaccepted invitations and spent rate-limit rows (`lib/retention/expired-rows.ts`) |
| `/api/cron/avserv-checks` | 14:00 | `portal-avserv-checks` | Admin → AvServ checks |
| `/api/cron/patrol-reverify` | 15:00 | `portal-patrol-reverify` | ski patrol re-verification reminders |
| `/api/cron/sar-no-admin` | 15:30 | `portal-sar-no-admin` | emails SAR approvers, daily while it lasts, about any live team with no admin (`lib/sar/no-admin.ts`) |
| `/api/cron/deletion-clock` | 16:00 | `portal-deletion-clock` | CPA 45-day clock warnings |
| `/api/cron/cron-watch` | 19:30 | `portal-cron-watch` | checks every job above succeeded since its last scheduled run (`lib/cron/watch.ts`, table `cron_runs`); emails rmdig admins, daily while it lasts, about any that didn't |

Each run checks in with Sentry (`lib/cron/run.ts`): a run that throws, or
reports a failure, is a failed check-in plus an issue; a run that never
happens (lost `CRON_SECRET`, a dropped `vercel.json` entry, a broken deploy) is
a missed check-in. Monitors are created on the first check-in.

Sentry's free plan includes **one** cron monitor; more need a paid plan
(owner, 2026-11-11: not worth it yet). That one is `portal-cron-watch`: in
Sentry → Crons, set its alert to notify you, and leave the others without
alerts. The watch covers them: every successful run is recorded in
`cron_runs`, and the watch calls a job late when it hasn't succeeded since its
last scheduled time plus its margin. A late job is a `cron.watch.late` issue,
an email to rmdig admins and a failed `portal-cron-watch` check-in. If the
watch itself stops, every other job notices on its next run and sends
`cron.watch.missed` to Sentry, so the watch is covered even while its monitor
has no alert (Sentry wouldn't take one on 2026-11-11; add it when it does).
What only the monitor catches is every job stopping at once, such as a broken
deploy or Vercel's crons stopping (an unset `CRON_SECRET` is already reported,
below). A missed run is noticed by 19:30 UTC that day, not at the
minute. Never turn off a job to
save a monitor: `sar-retention`, `expired-rows` and `deletion-clock` carry
retention and CPA obligations. An unset `CRON_SECRET` also sends
`cron.<job>.unconfigured` to Sentry. Run any of them by hand with
`curl -H "Authorization: Bearer $CRON_SECRET" https://rmdig.ai<route>`.

Email failures anywhere in the portal reach Sentry from `lib/email/send.ts`
(`email.<kind>.failed`), whatever the caller does with them.

## Unfinished surfaces (feature flags)

The advertiser portal (`/advertiser/*`, `/advertiser-invite`, Admin → Ad
approvals) and restriction reviews (`/account/review`, Admin → Restriction
reviews) call AvServ endpoints that don't exist yet, so they're off:
`FEATURE_ADVERTISER_PORTAL` and `FEATURE_RESTRICTION_REVIEW` (Vercel env,
`on` | `off`, unset = `off`). Off, their pages 404 (`/account/review` says to
write to support), their server actions refuse, and the dashboard, sign-up and
admin hub don't offer them. Turn one on only after AvServ ships its routes and
the Admin → AvServ checks pass against them; redeploy after changing it.

## Vercel plan and spend management

The portal moves to Vercel Pro under owner decision D6, because Hobby is for
non-commercial use only. Pro brings per-minute crons, rollback to any earlier
production deployment, and a day of runtime logs.

- **Spend Management: notify, never pause.** Spend Management can pause every
  production deployment when the budget is reached, and Vercel turns that on by
  default. Keep **Pause Production Deployments** off: a pause answers 503 on
  `/privacy`, the deletion form and SAR intake, and stops the crons. Each
  project also has to be resumed by hand. Set an on-demand budget for alerts
  (50/75/100%, plus SMS at 100%) and let the owner decide.
- **Rollback.** On Pro, Instant Rollback (`vercel rollback`, or the dashboard's
  production tile) can go back to any deployment that was ever in production;
  on Hobby only one step. After a rollback, Vercel **stops auto-assigning
  production**: merges to `main` build but don't go live until you click **Undo
  Rollback** or run `vercel promote <deployment>`. A rollback restores old code
  and its crons, never the database, so a migration it predates stays applied.
- **Crons.** On Pro, `sar-alert-notify` runs every minute (D10, changed
  2026-11-11), `sar-node-check` and `sar-approval-notify` every 5 and `security-notices` every 10; see
  "Scheduled jobs and Sentry monitors". These keep Neon's compute awake around
  the clock, as UptimeRobot's 5-minute `/readyz` check already should; if
  Neon's compute hours jump after this, look here first.

## Outages and rollback

**Status page:** https://stats.uptimerobot.com/ZBWHy9EFCG (UptimeRobot, 5-minute
checks): the website and portal (`rmdig.ai/readyz`), the public site, and each
alert server's `/readyz`, listed separately. It's linked from the error pages,
the maintenance screen, `/support` and the public footer
(`lib/status-page.ts`). Keep it AvAI-only, and word any announcement plainly:
no "real-time", "24/7", "always", "guaranteed", "never miss" or "redundant"
(CLAUDE.md §0). Backup-mirror heartbeats are on Healthchecks.io and stay
private.

**Detect.** Two probes, two meanings:

| URL | 200 means | Pages you? |
|---|---|---|
| `/healthz` | the deployment is running | no, it never touches the database |
| `/readyz` | the database answers **and** holds every migration this build ships | yes: UptimeRobot monitor, push alerts |

`/readyz` returns 503 with `checks.database` (`ok` / `unreachable`) and
`checks.schema` (`ok` / `behind` / `unknown`). The cause is in the logs
(`readyz.database_unreadable`, `readyz.schema_behind`), never in the body.

**Diagnose.**
```bash
vercel logs --environment production --level error --since 1h --no-branch -x
vercel env ls production | grep -E ' DATABASE_URL '   # exactly that name (the DATABSE_URL outage)
curl -s https://rmdig.ai/readyz
```
- `database: ok, schema: behind` with the migrations table **missing** (log
  `readyz.database_unreadable`, code `42P01`): the URL reaches the wrong database.
  Re-pin (see "Connecting to production").
- `database: ok, schema: behind` otherwise (log `readyz.schema_behind`): a
  migration merged before it was applied; run it ("Run a production migration").
- `database: unreachable`: wrong host or credentials (re-pin), or Neon itself;
  check Neon status and the project's compute in the Neon console.

**Roll back a bad deploy.** Vercel → Deployments → the last good production
deployment → **Instant Rollback** (or `vercel rollback <deployment-url>`). It
swaps the alias in seconds and doesn't rebuild. A rollback doesn't undo a
migration: if the bad deploy shipped one, the old code runs against the new
schema, which is the normal state before any merge (§3.8) and is safe for
additive migrations.

**After.** Record the incident in `docs/plans/00_status.md` with the cause and the
lesson, and add any new step here.

**Probe cost.** Neon's free compute suspends after 5 minutes idle. A `/readyz`
probe every 5 minutes keeps it awake around the clock; every 10 minutes keeps
it awake about half the time. Pick the interval against the plan's compute
allowance (infrastructure.md "Maintenance").

## Routine maintenance

See [infrastructure.md](infrastructure.md) §Maintenance for the schedule:
- **Credential rotation** — every secret, its cadence and what rotating it breaks:
  "Key rotation" above.
- **DMARC tightening** — `p=quarantine` → `p=reject` after clean aggregate reports.
- **Neon compute** — free tier auto-suspends after 5 min idle; bump to paid once
  real users are on.
- **Sentry quota** — watch the 5k errors/month free tier during soft launch.
