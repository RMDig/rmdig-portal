import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { DRILL_EMAIL_PATTERN } from "../sar/drill-address";

// The first four tables (users, accounts, sessions, verificationTokens) match
// the shape Auth.js's Drizzle adapter expects. Column names within these tables
// use camelCase in BOTH TS and Postgres — this matches the adapter's default
// schema exactly so future @auth/drizzle-adapter upgrades land without surgery.
// Our additions (passwordHash, displayName, createdAt) and our own tables
// (rateLimits) use snake_case DB columns as is conventional Postgres style.

// Why the signer said they're here (sign-up dropdown): routes SAR teams and
// advertisers to their onboarding forms after first sign-in. Purely a UX
// routing hint — it grants nothing; org/advertiser capability still comes only
// from the entities themselves (and SAR approval stays manual per §0).
export const signupIntent = pgEnum("signup_intent", ["explorer", "sar", "advertiser"]);

// A drill login's address (plan 37 DR3), shared with the forms.
export { DRILL_EMAIL_PATTERN };

export const users = pgTable("users", {
  // Auth.js standard
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: timestamp("emailVerified", {
    mode: "date",
    withTimezone: true,
  }),
  image: text("image"),
  // Custom — null passwordHash means OAuth-only account (no credentials login)
  passwordHash: text("password_hash"),
  displayName: text("display_name"),
  // Direction-B identity link: the canonical AvServ account this portal user
  // maps to (rmdig-ai docs/plans/05). Nullable until the post-login map runs;
  // unique so two portal users can't claim the same AvServ account. Distinct
  // from users.id ON PURPOSE — users.id is referenced by Auth.js accounts/
  // sessions, so it must stay the portal's own identifier.
  avservAccountId: uuid("avserv_account_id").unique(),
  // MFA (TOTP). The secret is stored AES-256-GCM-encrypted (see lib/auth/mfa),
  // never plaintext — a DB read alone can't reconstruct anyone's second factor.
  // A non-null secret with a null mfaEnabledAt is a *pending* enrollment (QR
  // shown, code not yet verified); mfaEnabledAt being set means MFA is active.
  totpSecretEncrypted: text("totp_secret_encrypted"),
  mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
  // The TOTP time step (RFC 6238 counter) of the last code accepted, so a code
  // can't be used twice within its window (plan 36 H3). Moves only forward.
  totpLastStep: integer("totp_last_step"),
  // Opt-in security notices to the account email (plan 36 §5.3): off by
  // default, because the inbox may be the abuser's (rule 2). Set = on, since then.
  securityNoticesAt: timestamp("security_notices_at", { mode: "date", withTimezone: true }),
  // Nullable: pre-dropdown accounts (and OAuth sign-ups, which skip the form)
  // have no recorded intent and get the default explorer experience.
  signupIntent: signupIntent("signup_intent"),
  // Set when a Google sign-in landed on this row while it was unverified and
  // removed a password someone had set on it (lib/auth/oauth-link.ts). The
  // dashboard tells the owner once, then clears it when they dismiss the notice.
  oauthPasswordClearedAt: timestamp("oauth_password_cleared_at", { withTimezone: true }),
  // When this person confirmed they are 18 or older (owner, 2026-11-16; /terms
  // §1, /privacy Children). Set by the email sign-up form or, for Google
  // sign-ups and accounts made before it, by /confirm-age, which the portal
  // layout sends every signed-in account to until it is set. Never back-filled:
  // null means the person hasn't made the statement.
  ageConfirmedAt: timestamp("age_confirmed_at", { withTimezone: true }),
  // A drill login (plan 37 §4.2): set at insert, and a trigger (0036) refuses
  // any change to it, so a real account never becomes a drill one or the
  // reverse. A drill user joins only drill teams and never holds a platform role
  // (triggers on org_memberships and user_platform_roles).
  isDrill: boolean("is_drill").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
},
  (t) => [
    // An address the operator reads (plan 37 DR3), so a drill login's alert
    // emails and password resets reach someone.
    check("users_drill_email", sql`NOT ${t.isDrill} OR lower(${t.email}) ~ ${sql.raw(`'${DRILL_EMAIL_PATTERN}'`)}`),
  ],
);

// One-time MFA recovery codes. Stored as SHA-256 hashes (high-entropy random,
// so a fast hash is right — same reasoning as reset tokens); the plaintext is
// shown to the user exactly once at generation. usedAt marks a code as spent so
// each works only once.
export const mfaRecoveryCodes = pgTable(
  "mfa_recovery_codes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  // Composite natural key: a user can't hold the same code hash twice, and we
  // look codes up by (user_id, code_hash) — no surrogate id needed.
  (t) => [primaryKey({ columns: [t.userId, t.codeHash] })],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({ columns: [account.provider, account.providerAccountId] }),
  ],
);

// Passkeys (WebAuthn), a second factor beside TOTP (plan 36 §5.4, S-D5). Only
// the public key is held; the private key never leaves the user's device. A
// passkey can be added only while two-factor (TOTP) is on, so recovery codes
// exist if every passkey is lost, and turning two-factor off removes them.
// created_at is what makes a revoke "full" (device_revoke rev 2 §1.1: a passkey
// at least 7 days old), so it is never updated.
export const webauthnCredentials = pgTable(
  "webauthn_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // base64url, as the browser and SimpleWebAuthn report it.
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    transports: text("transports"),
    nickname: text("nickname").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { mode: "date", withTimezone: true }),
  },
  (t) => [index("webauthn_credentials_user_id_idx").on(t.userId)],
);

// Where the security-notice cron last read each AvServ node's security_events
// feed for one opted-in user (security_events.md §4: cursors are per node and
// opaque). Deleted with the user, and when notices are turned off.
export const securityNoticeCursors = pgTable(
  "security_notice_cursors",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    node: text("node").notNull(),
    cursor: text("cursor"),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.node] })],
);

// How a session last proved who it is, for the revoke's authStrength
// (device_revoke.md rev 2 §3.3): a password (with its second factor when
// two-factor is on), a Google sign-in, or a passkey (plan 36 PR 10). Null on
// sessions from before migration 0029, which count as "other".
export const SESSION_AUTH_METHODS = ["password", "oauth", "passkey"] as const;
export type SessionAuthMethod = (typeof SESSION_AUTH_METHODS)[number];

// `sessionToken` holds sha256(cookie token), never the token itself
// (lib/auth/session-adapter.ts; plan 36 §3.2), so a read of this table can't sign
// anyone in. `id` is the handle the session list and revoke use, so no token or
// hash reaches the browser. `authTime` is when this session last proved who it
// is (sign-in or re-authentication), for "recent login" (lib/auth/recent-auth.ts).
export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("sessionToken").primaryKey(),
    userId: uuid("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
    id: uuid("id").notNull().unique().defaultRandom(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    authTime: timestamp("auth_time", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    // Written when Auth.js extends the session (updateAge, once a day at most).
    lastSeenAt: timestamp("last_seen_at", { mode: "date", withTimezone: true }),
    // For "Safari on iPhone" in the session list. No IP is kept (plan 36 S-D4).
    userAgent: text("user_agent"),
    // Set with authTime, at sign-in and at every re-authentication.
    authMethod: text("auth_method").$type<SessionAuthMethod>(),
    // The passkey that proved it, when authMethod is "passkey" (its age decides
    // a full revoke). Cleared if the passkey is removed.
    authPasskeyId: uuid("auth_passkey_id").references(() => webauthnCredentials.id, { onDelete: "set null" }),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    check(
      "sessions_auth_method",
      sql`${t.authMethod} IS NULL OR ${t.authMethod} IN (${sql.raw(SESSION_AUTH_METHODS.map((m) => `'${m}'`).join(", "))})`,
    ),
  ],
);

// Security-relevant changes made through the portal, for the account's
// security view (plan 36 §3.3, §5.2), merged later with AvServ's own feed.
// Append-only. No free text and no IP: an abuser may hold the login (plan 36
// rule 1), so a row says what happened and when, never to whom or from where.
// A CHECK, not a Postgres enum, so adding a kind is a constraint swap rather
// than ALTER TYPE … ADD VALUE (which can't run inside drizzle's migration
// transaction on a fresh database).
export const ACCOUNT_SECURITY_EVENT_KINDS = [
  "password_changed",
  "password_reset",
  "mfa_enabled",
  "mfa_disabled",
  "recovery_codes_regenerated",
  "session_revoked",
  "sessions_revoked_others",
  "notices_on",
  "notices_off",
  "passkey_added",
  "passkey_removed",
  // AvServ doesn't log App Lock reset codes (security_events.md §1), so the
  // portal records issuing one. Never the code itself.
  "app_lock_reset_code_issued",
] as const;
export type AccountSecurityEventKind = (typeof ACCOUNT_SECURITY_EVENT_KINDS)[number];

export const accountSecurityEvents = pgTable(
  "account_security_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AccountSecurityEventKind>().notNull(),
    at: timestamp("at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    // The session that made the change, when there was one (a reset has none).
    // Not a foreign key: the session is often revoked by the change itself.
    sessionId: uuid("session_id"),
  },
  (t) => [
    index("account_security_events_user_at_idx").on(t.userId, t.at),
    check(
      "account_security_events_kind",
      sql`${t.kind} IN (${sql.raw(ACCOUNT_SECURITY_EVENT_KINDS.map((k) => `'${k}'`).join(", "))})`,
    ),
  ],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  },
  (vt) => [primaryKey({ columns: [vt.identifier, vt.token] })],
);

// Fixed-window rate limits (lib/rate-limit.ts), one row per key, e.g.
// "signin:<email>:<ip>" or "signup-ip:<ip>". The window starts at the first
// counted attempt and resets once windowSec has passed. Credentials sign-in's
// buckets are described in lib/auth/credentials-authorize.ts.
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// Platform-level roles, distinct from per-SAR-org roles (those come in P1.4 via
// org_memberships). A user has zero or more platform roles; most users have
// none (they're SAR-org members, not rmdig staff). rmdig_admin = full operator;
// rmdig_reviewer = approval-queue access — the SAR-org queue and (P2, operator
// decision 2026-06-16) the advertiser creative-approval queue (docs/plans/30 §3).
// Modeled as a join table rather than a column so the set grows without a
// migration and a user can hold both.
// rmdig_sar_approver is the only role that can decide SAR orgs (approve,
// reject, lifecycle) — CLAUDE.md §0. Only rmdig_admin grants it. rmdig_reviewer
// keeps the ad-approval queue only.
export const platformRole = pgEnum("platform_role", ["rmdig_admin", "rmdig_reviewer", "rmdig_sar_approver"]);

export const userPlatformRoles = pgTable(
  "user_platform_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: platformRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

// Pending platform-role (staff) invitations — the /admin/team path for seeding
// new admins/reviewers. Mirrors org_invitations (SHA-256 token hash, 14-day
// TTL, acceptedAt marks spent) with two deliberate tightenings for the
// privilege level: the accepter's session email must MATCH the invited email,
// and creating one requires the inviting admin to re-enter their password.
export const platformRoleInvitations = pgTable("platform_role_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  role: platformRole("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// Append-only audit of platform-role grants/revocations (mirrors the ledger
// pattern of sar_org_status_log: never updated, never deleted). targetEmail is
// denormalized so history survives target-account deletion.
export const platformRoleAction = pgEnum("platform_role_action", [
  "invite_created",
  "invite_cancelled",
  "granted",
  "revoked",
]);

export const platformRoleLog = pgTable("platform_role_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  action: platformRoleAction("action").notNull(),
  role: platformRole("role").notNull(),
  targetEmail: text("target_email").notNull(),
  targetUserId: uuid("target_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  actorUserId: uuid("actor_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// Password-reset tokens. Distinct from verification_tokens on purpose: a
// different lifecycle (single-use, 1-hour TTL) and a different threat model —
// we store only a SHA-256 hash of the token, never the plaintext, so a DB read
// can't be turned into an account takeover. The plaintext lives only in the
// emailed link. Keyed by user_id (FK, cascade) so a deleted user drops their
// tokens; token_hash is unique so a hash collision can't shadow another row.
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ── SAR org onboarding (P1.4) ────────────────────────────────────────────────
// A SAR org's lifecycle. The state machine (rmdig-ai docs/plans/06) is:
//   submitted → pending → approved → suspended → (reactivate) → pending
//                  └─ rejected → (appeal) → pending
// Manual approval is non-negotiable: SAR orgs receive safety-of-life alerts, so
// an unverified org reaching `approved` is a critical failure mode (doc 01).
export const sarOrgStatus = pgEnum("sar_org_status", [
  "pending",
  "approved",
  "rejected",
  "suspended",
  // Leaving the program (AvServ plan 41 §2.5): no new offers or binds, but
  // check-outs already bound keep the team until they end. Withdrawn once
  // every AvServ node reports no open bindings; the row stays for history.
  "leaving",
  "withdrawn",
]);

// What kind of organization is applying. Drives the operator's verification
// (a county SAR registration vs a 501(c)(3) letter prove different things).
// `other` pairs with sar_orgs.operating_status_other free text.
export const operatingStatus = pgEnum("operating_status", [
  "county_sar",
  "state_sar",
  "501c3",
  "nonprofit",
  "volunteer_group",
  "other",
]);

// Per-org membership roles, distinct from platform roles (userPlatformRoles).
// Additive in practice (an admin can also respond); least-privilege at invite —
// invitations default to `responder` and admins promote explicitly (doc 01).
export const orgRole = pgEnum("org_role", ["admin", "dispatcher", "responder"]);

// Audit actions recorded in sar_org_status_log. `changes_requested` is a
// transition that leaves status at `pending` but is still logged (the operator
// asked the submitter for more), which is why the log keys on an action rather
// than only a status delta.
export const sarOrgAction = pgEnum("sar_org_action", [
  "submitted",
  "approved",
  "rejected",
  "changes_requested",
  "suspended",
  "reactivated",
  // The org's admin edited a pending application (after changes were
  // requested, or before review) and sent it back to the queue.
  "resubmitted",
  "leaving",
  "withdrawn",
  // Staff re-verified a ski patrol (yearly, AvServ plan 41 §2.4).
  "reverified",
  // A drill team (plan 37): registered from /admin with nothing outside RMDig
  // verified, and activated by the operator. Never an approval of a real team.
  "drill_registered",
  "drill_activated",
  // A leaving team's notice undone, by its admin or by staff (plan 33 §6.9).
  "leaving_undone",
]);

// What kind of organization this is (AvApp doc 36 §9.3). Both go through the
// same manual approval (CLAUDE.md §0); ski patrols also need a call back to the
// resort's published number before approval (runbook "Review a SAR org
// application").
export const orgType = pgEnum("org_type", ["sar_team", "ski_patrol"]);

// Who may name a team on a check-out (plan 33 D4; sar_team_sync.md §5
// `acceptanceMode`): anyone who accepts its terms, or only those the team
// approves (sar_terms.md §6).
export const sarAcceptanceMode = pgEnum("sar_acceptance_mode", ["open", "confirm_first"]);

// SAR organizations. The service-area polygon lives in a separate `region_geom`
// PostGIS column (geography(Polygon,4326)) added by a raw-SQL migration and read/
// written via sql`` in lib/sar/geo.ts — Drizzle's pg-core has no geography type,
// so keeping it out of this schema is deliberate (rmdig-ai docs/plans/06), not an
// omission. Because the column is absent from both this schema and every drizzle
// snapshot, `drizzle-kit generate` never diffs or drops it. Stripe/donation
// columns are Phase 4 and intentionally excluded (bootstrap §1, no scope creep).
export const sarOrgs = pgTable("sar_orgs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgType: orgType("org_type").default("sar_team").notNull(),
  name: text("name").notNull(),
  // Public-facing blurb shown on the (future) org page; optional at submit.
  description: text("description"),
  // Human-readable region label ("San Juan County, CO"). The authoritative
  // service area is region_geom; this is for display and operator scanning.
  regionName: text("region_name"),
  contactName: text("contact_name").notNull(),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone"),
  operatingStatus: operatingStatus("operating_status").notNull(),
  operatingStatusOther: text("operating_status_other"),
  // Proof of operating status (county registration, 501(c)(3) letter, …) in
  // Vercel Blob. Required for every real org (sar_orgs_proof_unless_drill): a
  // submission without proof can't be reviewed. Only a drill team has none,
  // because nothing outside RMDig is verified for it (plan 37 §4.1).
  proofDocUrl: text("proof_doc_url"),
  // Proof of authority (AvServ plan 81 §3, D3), in the same private Blob
  // store: a county or state SAR team's governing-body resolution or sheriff's
  // letter, a ski patrol's consent letter from its ski area. Required for those
  // while the org is under review or live (sar_orgs_authority_when_required,
  // lib/sar/authority-doc.ts); optional for every other team.
  authorityDocUrl: text("authority_doc_url"),
  // Proof-document retention (AvServ plan 81 §3, P5; lib/sar/proof-retention.ts):
  // both files are deleted from Blob, and their URLs cleared, 1 year after a
  // rejection and 3 years after an approved team's Agreement ends (withdrawn),
  // unless a retention hold is open. The row and its history stay.
  proofDeletedAt: timestamp("proof_deleted_at", { withTimezone: true }),
  // A Blob delete that failed is retried every day and counted; staff are
  // paged once it has been failing for 3 days. Cleared when it succeeds.
  proofDeleteFailingSince: timestamp("proof_delete_failing_since", { withTimezone: true }),
  proofDeleteFailures: integer("proof_delete_failures").default(0).notNull(),
  status: sarOrgStatus("status").default("pending").notNull(),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  // set null on actor deletion so the org row (and its approved state) survives
  // an operator account being removed — the audit log keeps the full history.
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  // Most recent reject reason / change-request note shown to the submitter. The
  // append-only sar_org_status_log keeps the full per-transition history.
  reviewNote: text("review_note"),
  // AvServ team sync (AvServ sar_team_sync.md). Bumped on every change that
  // is sent; AvServ keeps the highest revision on every node.
  syncRevision: integer("sync_revision").default(0).notNull(),
  // What staff review (CLAUDE.md §0): bumped by every applicant edit and every
  // staff decision. The review form carries the value the reviewer saw, and a
  // decision applies only if it still matches, so nobody approves an
  // application they haven't seen.
  reviewRevision: integer("review_revision").default(0).notNull(),
  leavingNoticeAt: timestamp("leaving_notice_at", { withTimezone: true }),
  // Ski patrols: verified on approval and every 12 months after.
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  reverifyBy: timestamp("reverify_by", { withTimezone: true }),
  // A drill team (plan 37 §4.1; AvServ plan 66 R4): set at insert, and a
  // trigger (0036) refuses any change to it. A real team never becomes a drill
  // team (its users' alerts would stop reaching rescuers), and a drill team
  // never becomes a real one. Synced to AvServ as `drill: true`.
  isDrill: boolean("is_drill").default(false).notNull(),
  // The team's on-call email channel (plan 33 9.10, D9; G1): AvServ emails this
  // address directly with each alert its terms list `email` for. Set only by
  // confirming a link sent to the address (sar_oncall_email_verifications), so
  // both are set or neither. A change keeps this address until the new one is
  // confirmed, so alerts never go nowhere.
  oncallEmail: text("oncall_email"),
  oncallEmailVerifiedAt: timestamp("oncall_email_verified_at", { withTimezone: true }),
  // The most check-outs AvServ binds to the team at once (plan 33 D5, 9.7;
  // sar_team_sync.md §5 `maxActiveCheckouts`). Null: no limit. Set by the
  // team's admins; each change is in sar_org_settings_log.
  maxActiveCheckouts: integer("max_active_checkouts"),
  // Open, or confirm-first (plan 33 D4, 9.8). Set by the team's admins; each
  // change is in sar_org_settings_log.
  acceptanceMode: sarAcceptanceMode("acceptance_mode").default("open").notNull(),
  // The newest pending acceptance a confirm-first team's admins were emailed
  // about (plan 33 9.8; lib/sar/approval-notify.ts), to the millisecond. A
  // newer one on any node emails them again.
  approvalNotifiedThrough: timestamp("approval_notified_through", { withTimezone: true }),
},
  // Its evidence (status log, intake messages, acks, view logs, membership
  // log, terms) references it ON DELETE RESTRICT: an org with history can't
  // be deleted, only withdrawn (runbook "Removing a SAR org").
  (t) => [
    // The operator approvals queue lists pending orgs; index the status it filters on.
    index("sar_orgs_status_idx").on(t.status),
    // One verified phone → one live SAR org (anti-abuse + a unique callback
    // number for vetting). Rejected and withdrawn orgs are final (no transition
    // leaves either), so they release the number: a rejected applicant can
    // reapply with their own phone (owner decision 2026-10-09). Partial:
    // legacy/unverified rows may hold NULL. sar_org_holds_phone() is defined in
    // migration 0025: it compares the status as text, because naming
    // 'withdrawn' as an enum literal fails when a fresh database applies 0020
    // (which added that value) and this index in one transaction.
    // Drill teams are left out (owner, 2026-11-13): only an rmdig admin
    // registers one, always with the operator's own drill phone, so the
    // anti-abuse reason doesn't apply, and a second drill team needs the same
    // number. Real teams still hold one number each, and a drill team's
    // number never blocks a real team's.
    uniqueIndex("sar_orgs_contact_phone_live_unique")
      .on(t.contactPhone)
      .where(sql`contact_phone IS NOT NULL AND sar_org_holds_phone(status) AND NOT is_drill`),
    // A deleted proof (plan 81 P5) is the only other way to have none.
    check("sar_orgs_proof_unless_drill", sql`${t.isDrill} OR ${t.proofDocUrl} IS NOT NULL OR ${t.proofDeletedAt} IS NOT NULL`),
    // Deleted means both files are gone, never one left behind.
    check("sar_orgs_proof_deleted_whole", sql`${t.proofDeletedAt} IS NULL OR (${t.proofDocUrl} IS NULL AND ${t.authorityDocUrl} IS NULL)`),
    // Mirrors authorityDocRequired (lib/sar/authority-doc.ts). Not required once
    // rejected or withdrawn: such an org receives nothing, and the three test
    // applications rejected in 2026-10 predate the field. No path reopens a
    // rejected application, so the rule can't be dodged by reopening one.
    // sar_org_status_final() is defined in migration 0048 (enum-safe on a
    // fresh database, as sar_org_holds_phone in 0025).
    check(
      "sar_orgs_authority_when_required",
      sql`${t.isDrill} OR ${t.authorityDocUrl} IS NOT NULL OR sar_org_status_final(${t.status}) OR NOT (${t.operatingStatus} IN ('county_sar', 'state_sar') OR ${t.orgType} = 'ski_patrol')`,
    ),
    // AvServ refuses any other drill team (422 drill_team_invalid), so the
    // portal refuses it first: SAR type, and "drill" in the name.
    check(
      "sar_orgs_drill_shape",
      sql`NOT ${t.isDrill} OR (${t.name} ILIKE '%drill%' AND ${t.orgType} = 'sar_team')`,
    ),
    check("sar_orgs_oncall_email_verified", sql`(${t.oncallEmail} IS NULL) = (${t.oncallEmailVerifiedAt} IS NULL)`),
    // AvServ's range (422 capacity_invalid outside it).
    check("sar_orgs_max_active_checkouts_range", sql`${t.maxActiveCheckouts} IS NULL OR ${t.maxActiveCheckouts} BETWEEN 1 AND 10000`),
  ],
);

// A link sent to a team's proposed on-call address (plan 33 9.10). Only the
// SHA-256 of the token is stored; the plaintext is only in the email. One open
// request per team: a new one replaces the last. Kept once used, as the record
// of who asked for the address and when it was confirmed.
export const sarOncallEmailVerifications = pgTable(
  "sar_oncall_email_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    address: text("address").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [index("sar_oncall_email_verifications_org_id_idx").on(t.orgId)],
);

// Org membership with role. Composite PK (org_id, user_id): a user holds at most
// one role row per org; promotion updates the role in place. Both FKs cascade —
// deleting an org or a user removes their membership rows.
export const orgMemberships = pgTable(
  "org_memberships",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: orgRole("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    // "Which orgs does this user belong to?" (nav, permission checks) filters on
    // user_id alone, which the (org_id, user_id) PK can't serve — index it.
    index("org_memberships_user_id_idx").on(t.userId),
  ],
);

// Pending member invitations. We store only a SHA-256 hash of the token (the
// plaintext lives solely in the emailed link), mirroring password_reset_tokens
// and mfa_recovery_codes — a DB read can't be turned into an org takeover. TTL
// 14 days (doc 06); acceptedAt marks it spent so a token works once.
export const orgInvitations = pgTable("org_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => sarOrgs.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: orgRole("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
},
  // The members page lists an org's invitations; index the org_id it filters on.
  (t) => [index("org_invitations_org_id_idx").on(t.orgId)],
);

/** A real team's activation checklist as recorded at Approve (plan 33 §6.9
 *  G2; built and judged in lib/sar/activation-checklist.ts). */
/** One node's part of a team's latest test alert (lib/sar/test-alert.ts). */
export interface TestAlertNodeFact {
  node: string;
  /** Null when the node gave no answer; `error` then says why. */
  testId: string | null;
  error: string | null;
  /** AvServ's result for each channel ("delivered", "accepted", "failed", …). */
  portal: string | null;
  email: string | null;
  /** The intake holds the test message, and a member marked it received. */
  portalArrived: boolean;
  portalReceived: boolean;
  /** A member entered the code the email carried. */
  emailConfirmed: boolean;
}

// 2: the test alert's facts per node (F2b), where 1 held "pending_avserv".
// No version 1 record was ever written: item 3 kept every real team pending.
export interface ActivationChecklistRecordV2 {
  version: 2;
  /** "beta_single": one reviewer, during the beta (3–5 teams). */
  reviewMode: "beta_single";
  items: Array<{ id: "callback" | "channels" | "test_alert" | "terms_area"; status: "pass" | "fail"; detail: string }>;
  answers: { callbackNumber: string; callbackSpokeTo: string; termsFloor: boolean; largeAreaResolved: boolean };
  facts: {
    oncallEmailVerified: boolean;
    members: number;
    admins: number;
    publishedTermsVersion: number | null;
    areaKm2: number | null;
    largeArea: boolean;
    /** The latest test (null: none sent), against the nodes configured at Approve. */
    testAlert: { requestedAt: string | null; expired: boolean; configuredNodes: string[]; nodes: TestAlertNodeFact[] };
  };
}

/** The team's acceptance of the Participation Agreement as Approve saw it. */
export interface AgreementAcceptanceFact {
  /** The version the portal presents; null while none is published. */
  currentVersion: number | null;
  /** The team's latest acceptance, of any version; null when none. */
  accepted: { version: number; acceptedAt: string; signerName: string; signerTitle: string } | null;
}

// 3: item 5, the Participation Agreement (AvServ plan 81 P6), and its fact.
// What Approve writes now; rows written before stay version 2.
export interface ActivationChecklistRecord {
  version: 3;
  reviewMode: ActivationChecklistRecordV2["reviewMode"];
  items: Array<{ id: ActivationChecklistRecordV2["items"][number]["id"] | "agreement"; status: "pass" | "fail"; detail: string }>;
  answers: ActivationChecklistRecordV2["answers"];
  facts: ActivationChecklistRecordV2["facts"] & { agreement: AgreementAcceptanceFact };
}

// Append-only audit of every SAR org status transition (submit/approve/reject/
// request-changes/suspend/reactivate). Mirrors the ledger audit pattern (doc 05):
// rows are never updated or deleted. fromStatus is null for the initial submit;
// note carries the operator's reject reason / change request. actorUserId set
// null on deletion so history outlives the operator account that made the call.
// Legal holds (AvServ plan 81 §3, D4; owner 2026-12-18). Staff set a hold on
// an org, with a reason, and release it the same way. Two kinds, set
// separately because the law may ask for either:
//   - retention: no scheduled deletion of anything the portal holds for the
//     org (proof files, alert copies, positions, acks, test alerts, view logs);
//   - erasure: a user's deletion request doesn't remove the org's copies of
//     that user's alerts and approval decisions (lib/deletion/intake-copies.ts).
// One open hold per org and kind. Rows are never deleted, and only the release
// is ever written after insert (migration 0049's trigger). Portal records only:
// whether a hold reaches AvServ's is a question for counsel (D4).
export const legalHoldKind = pgEnum("legal_hold_kind", ["retention", "erasure"]);

export const sarLegalHolds = pgTable(
  "sar_legal_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    kind: legalHoldKind("kind").notNull(),
    reason: text("reason").notNull(),
    setByUserId: uuid("set_by_user_id").references(() => users.id, { onDelete: "set null" }),
    setAt: timestamp("set_at", { withTimezone: true }).defaultNow().notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releasedByUserId: uuid("released_by_user_id").references(() => users.id, { onDelete: "set null" }),
    releaseReason: text("release_reason"),
  },
  (t) => [
    uniqueIndex("sar_legal_holds_one_open").on(t.orgId, t.kind).where(sql`released_at IS NULL`),
    index("sar_legal_holds_org_idx").on(t.orgId),
    check("sar_legal_holds_reason", sql`length(btrim(${t.reason})) > 0`),
    check(
      "sar_legal_holds_release_whole",
      sql`(${t.releasedAt} IS NULL) = (${t.releaseReason} IS NULL) AND (${t.releaseReason} IS NULL OR length(btrim(${t.releaseReason})) > 0)`,
    ),
  ],
);

// Each proof file the retention job deleted (plan 81 §3: "logged with org,
// file and reason"). Append-only (migration 0049's trigger). `replaced`: a
// file a resubmission replaced (sar_replaced_proof_files); its clock is the
// replacement.
export const proofFile = pgEnum("proof_file", ["organization", "authority"]);
export const proofDeletionReason = pgEnum("proof_deletion_reason", ["rejected", "agreement_ended", "replaced"]);

export const sarProofDeletions = pgTable(
  "sar_proof_deletions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    file: proofFile("file").notNull(),
    reason: proofDeletionReason("reason").notNull(),
    // When the rejection or the withdrawal that started the clock happened.
    clockStartedAt: timestamp("clock_started_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sar_proof_deletions_org_idx").on(t.orgId)],
);

// A proof file a resubmission replaced, so it's no longer the one on file.
// Migration 0052's trigger on sar_orgs writes a row whenever a file URL
// changes to another, so no path can leave the old file behind in Blob. The
// daily retention job deletes it (lib/sar/proof-retention.ts) unless the org
// is under a retention hold, then stamps deleted_at and writes the
// sar_proof_deletions row. A failed delete is retried daily and pages after 3.
export const sarReplacedProofFiles = pgTable(
  "sar_replaced_proof_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    file: proofFile("file").notNull(),
    url: text("url").notNull(),
    replacedAt: timestamp("replaced_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deleteFailingSince: timestamp("delete_failing_since", { withTimezone: true }),
    deleteFailures: integer("delete_failures").default(0).notNull(),
  },
  (t) => [
    index("sar_replaced_proof_files_pending_idx").on(t.replacedAt).where(sql`deleted_at IS NULL`),
    index("sar_replaced_proof_files_org_idx").on(t.orgId),
  ],
);

// One row of the Participation Agreement's Schedule A as the signer saw it:
// the team's details at acceptance (AvServ plan 81 P6; owner 2026-12-18:
// snapshot at acceptance). Stored as shown, so the record outlives label
// changes, and the fingerprint can be recomputed from it.
export interface AgreementScheduleRow {
  item: string;
  answer: string;
}

// The team's acceptance of the SAR Team Participation Agreement (AvServ plan
// 81 §4, D5). Accepted in the portal by an admin of the team, who types their
// name and title. The record is append-only (migration trigger): org, account,
// signer's name and title, Agreement version, Schedule A as shown, the sha256
// of the whole text shown, and when. Approve and reactivate need an
// acceptance of the current version (lib/sar/participation-agreement).
export const sarAgreementAcceptances = pgTable(
  "sar_agreement_acceptances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    // The signer's account. Null once that account is deleted; the typed name
    // and title stay as the team's record.
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    signerName: text("signer_name").notNull(),
    signerTitle: text("signer_title").notNull(),
    agreementVersion: integer("agreement_version").notNull(),
    scheduleA: jsonb("schedule_a").$type<AgreementScheduleRow[]>().notNull(),
    // Hex SHA-256 of the UTF-8 bytes of the text shown (Agreement + Schedule A).
    textSha256: text("text_sha256").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("sar_agreement_acceptances_org_idx").on(t.orgId, t.acceptedAt),
    check("sar_agreement_acceptances_signer", sql`length(btrim(${t.signerName})) > 0 AND length(btrim(${t.signerTitle})) > 0`),
    check("sar_agreement_acceptances_sha256", sql`${t.textSha256} ~ '^[0-9a-f]{64}$'`),
    check("sar_agreement_acceptances_version", sql`${t.agreementVersion} >= 1`),
  ],
);

// The declaration an applicant ticks on /sar/new and again on each resubmit,
// with their role in the organization (AvServ plan 81, Application Part 2):
// who ticked it, when, and the exact wording shown. Kept as long as the org's
// record; a trigger in 0051 refuses edits and deletes.
export const sarApplicationDeclarations = pgTable(
  "sar_application_declarations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    // The applicant's account. Null once that account is deleted.
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    occasion: text("occasion", { enum: ["submitted", "resubmitted"] }).notNull(),
    applicantRole: text("applicant_role").notNull(),
    declarationVersion: integer("declaration_version").notNull(),
    // The wording as shown, every statement ticked (lib/sar/application-declaration.ts).
    declarationText: text("declaration_text").notNull(),
    declaredAt: timestamp("declared_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("sar_application_declarations_org_idx").on(t.orgId, t.declaredAt),
    check("sar_application_declarations_occasion", sql`${t.occasion} IN ('submitted', 'resubmitted')`),
    check("sar_application_declarations_role", sql`length(btrim(${t.applicantRole})) > 0`),
    check("sar_application_declarations_text", sql`length(btrim(${t.declarationText})) > 0`),
    check("sar_application_declarations_version", sql`${t.declarationVersion} >= 1`),
  ],
);

export const sarOrgStatusLog = pgTable("sar_org_status_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => sarOrgs.id, { onDelete: "restrict" }),
  action: sarOrgAction("action").notNull(),
  fromStatus: sarOrgStatus("from_status"),
  toStatus: sarOrgStatus("to_status").notNull(),
  note: text("note"),
  actorUserId: uuid("actor_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  // An approval's activation checklist (plan 33 §6.9 G2): every answer and
  // check as the approver saw it (lib/sar/activation-checklist.ts). Null for
  // every other action.
  checklist: jsonb("checklist").$type<ActivationChecklistRecordV2 | ActivationChecklistRecord>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
},
  // History is always read per-org, newest first; index org_id for that lookup.
  (t) => [index("sar_org_status_log_org_id_idx").on(t.orgId)],
);

// Every change to a team's service area (plan 33 D3, step 9.4): an approved
// team edits its own area, so each edit is logged with the old and new shape,
// synced and emailed to staff. Append-only by convention, like the other logs.
// The shapes are GeoJSON Polygons as stored (not simplified); jsonb, not
// geography, because the log is read, never matched against.
export const sarOrgAreaLog = pgTable(
  "sar_org_area_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    // Null for the first area an org ever had.
    fromArea: jsonb("from_area").$type<{ type: "Polygon"; coordinates: number[][][] }>(),
    toArea: jsonb("to_area").$type<{ type: "Polygon"; coordinates: number[][][] }>().notNull(),
    fromAreaKm2: doublePrecision("from_area_km2"),
    toAreaKm2: doublePrecision("to_area_km2").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sar_org_area_log_org_id_idx").on(t.orgId)],
);

// Each change a team's admins make to the team's check-out settings (plan 33
// 9.7): which setting, from what to what, by whom. Append-only, kept with the
// team (ON DELETE RESTRICT, like the area log). Values are text: a cap's
// number, or empty for no limit.
export const sarOrgSettingsLog = pgTable(
  "sar_org_settings_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    setting: text("setting").$type<"max_active_checkouts" | "acceptance_mode">().notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sar_org_settings_log_org_id_idx").on(t.orgId)],
);

// A confirm-first team's decision on one user's acceptance (plan 33 D4, 9.8;
// sar_terms.md §6), as the portal sent it: written before it is sent, so a
// decision asked for is never lost, then each node's answer. AvServ keeps the
// decisions themselves (append-only, replicated; the latest wins); this is the
// portal's audit of who on the team decided what. The idempotency key is the
// decision id every node gets.
export const sarApprovalDecisions = pgTable(
  "sar_approval_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    acceptanceId: text("acceptance_id").notNull(),
    state: text("state").$type<"approved" | "declined">().notNull(),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    // [{ node, ok, decidedAt? , code? }] once the nodes answered.
    nodeResults: jsonb("node_results").$type<Array<{ node: string; ok: boolean; decidedAt?: string; code?: string }>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("sar_approval_decisions_org_id_idx").on(t.orgId),
    check("sar_approval_decisions_state", sql`${t.state} IN ('approved', 'declined')`),
  ],
);

// The outcome of the last team sync to each AvServ node (sar_team_sync.md):
// the portal sends to every node and shows each node's state to staff.
export const sarOrgSync = pgTable(
  "sar_org_sync",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "cascade" }),
    // The node's base URL host, e.g. avserv-2.rmdig.ai.
    node: text("node").notNull(),
    revision: integer("revision").notNull(),
    // ok: the node holds this revision. error: the PUT failed (see code).
    // skipped: nothing to send yet (e.g. no published terms).
    outcome: text("outcome").$type<"ok" | "error" | "skipped">().notNull(),
    usable: boolean("usable"),
    unusableReason: text("unusable_reason"),
    errorCode: text("error_code"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull(),
    // When this node last accepted a PUT (avserv_synced_at in the contract).
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    // The node's own view, read after each sync (GET, sar_team_sync.md §5.4;
    // plan 33 §6.9 F4): what would make the team usable again there, and the
    // alerts it holds back until then. view_error: the read failed (the rest
    // is the last good read).
    remedy: text("remedy"),
    waitingAlerts: integer("waiting_alerts"),
    activeCheckouts: integer("active_checkouts"),
    overCapacity: boolean("over_capacity"),
    viewReadAt: timestamp("view_read_at", { withTimezone: true }),
    viewError: text("view_error"),
    // The remedy the team's admins were last emailed about for this node, so
    // a problem is emailed once, again only if it changes, and afresh after
    // it clears.
    remedyNotified: text("remedy_notified"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.node] })],
);

// Alerts AvServ delivered to a team on the portal channel (AvServ
// sar_portal_intake.md). One row per message: messageId is the delivery's
// ledger key on the sending node (also the Idempotency-Key), so a retry is a
// 409 duplicate; alertId groups both nodes' deliveries of one alert. The
// payload holds the alert as sent (user display name, last fix, planned route,
// expected return, note): never the contact's identity or the user's email.
export const sarIntakeMessages = pgTable(
  "sar_intake_messages",
  {
    messageId: text("message_id").primaryKey(),
    alertId: text("alert_id").notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    capability: text("capability"),
    node: text("node").notNull(),
    drill: boolean("drill").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    payload: jsonb("payload").notNull(),
  },
  (t) => [index("sar_intake_messages_org_alert_idx").on(t.orgId, t.alertId)],
);

// The team email for one alert or update (lib/sar/alert-notify.ts). Both
// AvServ nodes deliver every message, so the first copy to arrive claims the
// email here with a unique (org, alert, kind) insert: exactly one claimant
// sends, whatever the timing. The row records the attempt state so a failed or
// interrupted send is retried (by the other node's copy, or the daily
// sar-alert-notify cron) and given up loudly after a bounded number of tries.
// leased_until fences concurrent attempts; delivered_user_ids keeps a retry
// from emailing a member twice. Deleted with the intake message that claimed
// it (retention), so it never outlives the alert.
export const sarAlertNotifyStatus = ["pending", "sent", "failed", "abandoned", "superseded"] as const;

export const sarAlertNotifications = pgTable(
  "sar_alert_notifications",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    alertId: text("alert_id").notNull(),
    kind: text("kind").notNull(),
    messageId: text("message_id")
      .notNull()
      .references(() => sarIntakeMessages.messageId, { onDelete: "cascade" }),
    status: text("status", { enum: sarAlertNotifyStatus }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    leasedUntil: timestamp("leased_until", { withTimezone: true }),
    deliveredUserIds: uuid("delivered_user_ids").array().notNull().default(sql`'{}'::uuid[]`),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.alertId, t.kind] }),
    // The retry sweep reads only what is still owed.
    index("sar_alert_notifications_open_idx").on(t.status).where(sql`status IN ('pending', 'failed')`),
  ],
);

// A team member marked an alert received (AvServ contacts_delete_and_sar_ack.md
// §2). Means "received", never "responding"; it suppresses nothing. First ack
// per team and alert wins, as in AvServ.
export const sarAlertAcks = pgTable(
  "sar_alert_acks",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    alertId: text("alert_id").notNull(),
    ackedByUserId: uuid("acked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    ackedAt: timestamp("acked_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.alertId] })],
);

// Who opened a team's alerts (docs/plans/33: AvServ logs the disclosure, the
// portal logs the viewing).
export const sarAlertViewLog = pgTable(
  "sar_alert_view_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    alertIds: text("alert_ids").array().notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sar_alert_view_log_org_idx").on(t.orgId)],
);

// A team's test alert, one row per node per test (AvServ sar_test_alert.md;
// plan 33 §6.9 G2 item 3). Staff send it to every node at once (run_id groups
// them); each node's answer is recorded as it came, and the team proves each
// path here: a member marks the intake message received, and enters the code
// the node's email carried. The code is stored hashed with the test id, and
// guesses are capped. Deleted ALERT_DAYS after it was sent (retention); the
// approval's checklist keeps what it showed.
export const sarTestAlerts = pgTable(
  "sar_test_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    /** The portal's name for the node (its host), as in sar_org_sync. */
    node: text("node").notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
    /** Null: the node gave no usable answer; error_code says why. */
    testId: text("test_id"),
    errorCode: text("error_code"),
    avservNode: text("avserv_node"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    portalResult: text("portal_result"),
    portalDetail: text("portal_detail"),
    emailResult: text("email_result"),
    emailDetail: text("email_detail"),
    codeHash: text("code_hash"),
    codeAttempts: integer("code_attempts").notNull().default(0),
    portalReceivedAt: timestamp("portal_received_at", { withTimezone: true }),
    portalReceivedByUserId: uuid("portal_received_by_user_id").references(() => users.id, { onDelete: "set null" }),
    emailConfirmedAt: timestamp("email_confirmed_at", { withTimezone: true }),
    emailConfirmedByUserId: uuid("email_confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("sar_test_alerts_run_node").on(t.runId, t.node),
    uniqueIndex("sar_test_alerts_test_id").on(t.testId).where(sql`test_id IS NOT NULL`),
    index("sar_test_alerts_org_idx").on(t.orgId, t.requestedAt),
    // An answer is all or nothing: a test id comes with its code.
    check("sar_test_alerts_answer", sql`(test_id IS NULL) = (code_hash IS NULL) AND (test_id IS NULL OR error_code IS NULL)`),
  ],
);

// Re-verification reminders sent for a ski patrol (lib/sar/reverify.ts). One
// row per (org, deadline, stage), claimed before sending so a stage goes out
// once; re-verifying sets a new reverify_by, which starts the stages afresh.
export const sarReverifyReminders = pgTable(
  "sar_reverify_reminders",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "cascade" }),
    reverifyBy: timestamp("reverify_by", { withTimezone: true }).notNull(),
    stage: text("stage", { enum: ["due_30", "due_7", "lapsed"] }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.reverifyBy, t.stage] })],
);

// Every /map view of a team's RED layer (docs/plans/33 §4 item 6), written
// before anything is shown. AvServ's data_share_log records the disclosure;
// this records who in the team viewed it, which items, and from which nodes.
export const sarMapViewLog = pgTable(
  "sar_map_view_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    itemIds: text("item_ids").array().notNull(),
    nodes: text("nodes").array().notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sar_map_view_log_org_idx").on(t.orgId)],
);

// Append-only audit of SAR org membership changes (docs/plans/33 §4 portal 7):
// who joined (by invitation), whose role changed, who was removed or left,
// and which invitations were revoked. The subject's email is snapshotted so
// the history reads correctly after an account is deleted.
export const orgMembershipAction = pgEnum("org_membership_action", [
  "joined",
  "role_changed",
  "removed",
  "left",
  "invite_revoked",
]);

export const orgMembershipLog = pgTable(
  "org_membership_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    action: orgMembershipAction("action").notNull(),
    subjectUserId: uuid("subject_user_id").references(() => users.id, { onDelete: "set null" }),
    subjectEmail: text("subject_email").notNull(),
    fromRole: orgRole("from_role"),
    toRole: orgRole("to_role"),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("org_membership_log_org_id_idx").on(t.orgId)],
);

// Team terms (docs/plans/33; AvServ plan 41, contract sar_terms.md; AvApp plan
// 47 §2.13). A SAR org writes the terms for being an emergency contact and
// chooses which services it provides through AvAI (capabilities, each with the
// channels it accepts). An rmdig operator reviews every version; publishing
// fixes the version number and the SHA-256 of the exact body bytes, which the
// app sends back on acceptance. A published version is immutable (a trigger in
// migration 0019 enforces it); changes are a new version.
export const sarTermsStatus = pgEnum("sar_terms_status", ["draft", "submitted", "published", "rejected"]);

export interface SarCapabilitySetting {
  name: "checkout_alerts" | "send_help_added" | "send_help_area" | "named_to_contacts" | "area_map" | "incident_alerts";
  channels: Array<"portal" | "email" | "webhook" | "sms">;
}

export const sarOrgTerms = pgTable(
  "sar_org_terms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    // Assigned at publish: 1, 2, 3… per org. Null while draft/submitted/rejected.
    version: integer("version"),
    body: text("body").notNull(),
    capabilities: jsonb("capabilities").$type<SarCapabilitySetting[]>().notNull(),
    // Hex SHA-256 of the UTF-8 bytes of `body`, set at publish.
    sha256: text("sha256"),
    status: sarTermsStatus("status").notNull().default("draft"),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    // Staff note on a rejection, shown to the org's admins.
    reviewNote: text("review_note"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    // Set at publish (AvServ sar_terms.md): false only when the body is
    // byte-identical to the previous version and capabilities were only
    // removed, so earlier acceptances carry forward. Any added capability or
    // changed text means users accept again.
    requiresReacceptance: boolean("requires_reacceptance"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sar_org_terms_org_version").on(t.orgId, t.version).where(sql`version IS NOT NULL`),
    // One open draft or submission per org at a time.
    uniqueIndex("sar_org_terms_one_open")
      .on(t.orgId)
      .where(sql`status IN ('draft', 'submitted')`),
    index("sar_org_terms_status_idx").on(t.status),
  ],
);

// ── Data / account-deletion requests (Colorado Privacy Act) ──────────────────
// The portal owns the user account, so the CPA deletion-on-request path lives
// here (AvApp doc 24 §1.4; doc 12 T20 — precise geolocation is SENSITIVE data
// under the CPA, so this path is a store-submission gate, not a nicety).
//
// Deliberately keyed by EMAIL with NO users FK: a request may come from an
// AvAI app user or an emergency contact who has no portal account at all, and
// the row must survive the very account deletion it asks for (it's the audit
// trail that the request was received and honored). Lifecycle:
//   pending_confirmation → confirmed → completed
// pending_confirmation = form submitted, confirmation email sent (unverified
// requests are never surfaced to the operator — anyone can type any address).
// confirmed = the emailed link was clicked, proving control of the address;
// operator + requester both notified; the CPA 45-day response clock is running.
// completed = operator finished erasure per docs/runbook.md and recorded it.
export const deletionRequestStatus = pgEnum("deletion_request_status", [
  "pending_confirmation",
  "confirmed",
  "completed",
]);

export const deletionRequests = pgTable(
  "deletion_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    // SHA-256 of the confirmation token (plaintext lives only in the emailed
    // link), mirroring password_reset_tokens — a DB read can't forge a
    // confirmed CPA request.
    tokenHash: text("token_hash").notNull().unique(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    status: deletionRequestStatus("status").default("pending_confirmation").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    // Operator's fulfillment note (what was erased, where). Audit, not user-facing.
    note: text("note"),
  },
  // The operator works the queue by status; requests are looked up per email
  // when fulfilling. Index both.
  (t) => [
    index("deletion_requests_status_idx").on(t.status),
    index("deletion_requests_email_idx").on(t.email),
  ],
);

// The portal's copies of an erased account's data that a team's erasure hold
// kept (lib/deletion/intake-copies.ts; AvServ plan 81 D4): one row per alert
// or approval request, written when the copies are kept. Releasing the hold
// deletes them in the same transaction as the release and stamps deleted_at,
// so a request completed while the hold was open still ends with its copies
// gone. The keys are AvServ's opaque ids, kept as the record of what went.
export const sarErasureHeldCopies = pgTable(
  "sar_erasure_held_copies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => deletionRequests.id, { onDelete: "restrict" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => sarOrgs.id, { onDelete: "restrict" }),
    // alert: an intake alert id (its messages and acks); acceptance: an
    // approval request's acceptance id (its decision).
    kind: text("kind", { enum: ["alert", "acceptance"] }).notNull(),
    copyKey: text("copy_key").notNull(),
    keptAt: timestamp("kept_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sar_erasure_held_copies_key").on(t.requestId, t.orgId, t.kind, t.copyKey),
    index("sar_erasure_held_copies_pending_idx").on(t.orgId).where(sql`deleted_at IS NULL`),
    check("sar_erasure_held_copies_kind", sql`${t.kind} IN ('alert', 'acceptance')`),
  ],
);

// ── Advertiser portal (P2 / v2+, docs/plans/30_advertiser_portal.md) ─────────
// Self-served sponsor ads that fund AvServ. The advertiser surface is the SAR-
// onboarding module with the nouns changed: a new principal (advertiser_accounts)
// reached through membership (advertiser_memberships), creatives that move through
// a manual operator-approval state machine (ad_creatives + ad_creative_status_log),
// grouped under campaigns. v2+ scope, off the v1/v1.5 critical path.
//
// Safety/privacy invariants baked into these types (AvApp doc 30 §0, doc 31 §0):
//   - `slot` is a CLOSED enum — there is no value that expresses a pre-safety-action
//     placement, so the schema cannot represent an ad in front of a safety tap.
//   - the region tuple is the ADVERTISER's chosen target zone, never user location.
//   - no per-user impression data lives here; impressions are aggregate-only and
//     owned by AvServ (the portal only ever displays them).

// An advertiser account's lifecycle. Far simpler than sar_orgs' submit→approve
// machine: an advertiser is vetted by the operator out of band before it transacts,
// so the account itself is just active/suspended — the *approval* gate that matters
// for a safety app lives on each creative (ad_creatives.status), not the account.
export const advertiserStatus = pgEnum("advertiser_status", ["active", "suspended"]);

// Per-advertiser membership roles, distinct from platform roles (userPlatformRoles)
// and from SAR org roles (orgRole). `admin` manages billing + members; `editor`
// authors creatives. Least-privilege at invite, mirroring orgRole.
export const advertiserRole = pgEnum("advertiser_role", ["admin", "editor"]);

// The closed set of ad placements (AvApp doc 30 §4 / doc 31 §1). post_checkin and
// post_checkout are independently buyable post-resolution slots; loading_idle is
// reserved (the client isn't wired for it yet, doc 31 §1) but modeled now so it
// needs no migration later. Every value is post-resolution or idle by construction
// — the §0 bright-line ("an ad may appear after a safety action resolves, never
// before one") holds for anything this enum can express.
export const adSlot = pgEnum("ad_slot", ["post_checkin", "post_checkout", "loading_idle"]);

// The advertiser's chosen ad-targeting lens (AvApp doc 31 §3). Deliberately SEPARATE
// from avalanche prediction's ForecastZone lens (T23, decided 2026-06-17): ads target
// where commerce happens (towns/counties/radii from off-the-shelf US Census data), not
// snowpack-shaped forecast polygons. `national` = app-wide (today's only authored mode);
// `radius` = a point + mileage; `admin` = one or more Census admin units at one level.
// Tier 3 (curated recreation presets) is deferred and would add a value here later.
export const adTargetKind = pgEnum("ad_target_kind", ["national", "radius", "admin"]);

// The Census administrative granularity for an `admin` target (doc 31 §3). FIPS codes
// in ad_creatives.target_admin_fips are all at this single level (state | county | place).
export const adAdminLevel = pgEnum("ad_admin_level", ["state", "county", "place"]);

// Creative approval state machine (docs/plans/30 §5):
//   draft → pending → approved → (suspended) → (reactivate) → pending
//              └─ rejected → (resubmit) → pending
// request_changes leaves status at `pending` (the note carries the ask), mirroring
// sarOrgStatus' changes_requested. Only `approved` creatives are eligible for the
// signed ad manifest (AvApp doc 30 §6) — manual approval is non-negotiable for a
// safety app.
export const adCreativeStatus = pgEnum("ad_creative_status", [
  "draft",
  "pending",
  "approved",
  "rejected",
  "suspended",
]);

// Audit actions recorded in ad_creative_status_log. Mirrors sarOrgAction: a
// transition keyed on action (not just a status delta) so `changes_requested`
// (which leaves status at pending) is still logged.
export const adCreativeAction = pgEnum("ad_creative_action", [
  "submitted",
  "approved",
  "rejected",
  "changes_requested",
  "suspended",
  "reactivated",
]);

// The billable advertiser entity (a gear shop, guide service, regional safety org).
// Mirrors sar_orgs in shape but without the proof-doc / region_geom apparatus — an
// advertiser's audience is per-creative targeting (the target_* columns on
// ad_creatives), not an org-level polygon. Stripe/billing columns are Phase 3 and
// intentionally excluded (no scope creep). PII (contact_*) lives here and never
// leaves the portal (doc 31 §7).
export const advertiserAccounts = pgTable("advertiser_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  contactName: text("contact_name").notNull(),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone"),
  websiteUrl: text("website_url"),
  status: advertiserStatus("status").default("active").notNull(),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
},
  // One verified phone → one advertiser account (mirrors sar_orgs; a number
  // may back one org of EACH type, uniqueness is per-table by design).
  (t) => [
    uniqueIndex("advertiser_accounts_contact_phone_unique")
      .on(t.contactPhone)
      .where(sql`contact_phone IS NOT NULL`),
  ],
);

// Advertiser membership with role. Composite PK (advertiser_id, user_id): a user
// holds at most one role row per advertiser; promotion updates in place. Both FKs
// cascade. Mirrors org_memberships exactly (including the user_id index for "which
// advertisers does this user belong to?").
export const advertiserMemberships = pgTable(
  "advertiser_memberships",
  {
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertiserAccounts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: advertiserRole("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    primaryKey({ columns: [t.advertiserId, t.userId] }),
    index("advertiser_memberships_user_id_idx").on(t.userId),
  ],
);

// A campaign groups creatives under an advertiser and (Phase 3) carries the buy /
// schedule. starts_on/ends_on are nullable until a buy is scheduled.
export const adCampaigns = pgTable(
  "ad_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertiserAccounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startsOn: timestamp("starts_on", { withTimezone: true }),
    endsOn: timestamp("ends_on", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  // The advertiser dashboard lists a campaign's creatives; campaigns list per
  // advertiser. Index advertiser_id for that lookup.
  (t) => [index("ad_campaigns_advertiser_id_idx").on(t.advertiserId)],
);

// One creative = one display bound to one slot — the unit the operator approves and
// the unit that lands in the signed manifest. v1 manifest is TEXT-ONLY (AvApp doc 31
// §2 `display`): headline + body. The image path (imageRef → R2 object key, doc 19
// §3) is RESERVED for a later manifest rev; the column exists now so adding image
// creatives needs no migration.
//
// The target_* columns are the advertiser's chosen ad-targeting lens (AvApp doc 31 §3,
// T23): `target_kind` discriminates national | radius | admin, and the remaining columns
// carry the kind-specific payload. This is the ADVERTISER'S chosen audience geometry,
// NEVER a user location — resolution happens on-device against the signed manifest
// (doc 31 §0.1/§3), never here. A CHECK enforces the per-kind shape structurally so a
// malformed target (e.g. a radius without a center, or an out-of-range mileage) can't
// persist. radius targets store lat/lon (the advertiser's pin) + a 5–250 mi radius;
// admin targets store one Census level + a non-empty array of FIPS codes at that level.
export const adCreatives = pgTable(
  "ad_creatives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => adCampaigns.id, { onDelete: "cascade" }),
    slot: adSlot("slot").notNull(),
    // The manifest `display` shape (doc 31 §2).
    headline: text("headline").notNull(),
    body: text("body").notNull(),
    altText: text("alt_text").notNull(),
    // Optional tap-through; validated https-only at the form/action layer.
    clickUrl: text("click_url"),
    // RESERVED (later manifest rev): R2 object key for an image creative.
    imageRef: text("image_ref"),
    // Ad-targeting lens (doc 31 §3). `national` (the default) = app-wide; the other
    // columns are NULL. `radius` = target_lat/lon (advertiser's pin) + target_radius_mi.
    // `admin` = target_admin_level + a non-empty target_admin_fips[]. The CHECK below
    // binds each kind to exactly its columns.
    targetKind: adTargetKind("target_kind").default("national").notNull(),
    targetLat: numeric("target_lat"),
    targetLon: numeric("target_lon"),
    targetRadiusMi: integer("target_radius_mi"),
    targetAdminLevel: adAdminLevel("target_admin_level"),
    targetAdminFips: text("target_admin_fips").array(),
    status: adCreativeStatus("status").default("draft").notNull(),
    // Latest reject/changes note shown to the advertiser; full history in the log.
    reviewNote: text("review_note"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Set once the portal has pushed an approved creative to AvServ (doc 31 §6).
    // approved but published_at null = "approved, not yet live" (never a false live).
    publishedAt: timestamp("published_at", { withTimezone: true }),
    avservCreativeRef: text("avserv_creative_ref"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  // The operator approval queue filters on status; the advertiser dashboard lists a
  // campaign's creatives. Index both.
  (t) => [
    index("ad_creatives_status_idx").on(t.status),
    index("ad_creatives_campaign_id_idx").on(t.campaignId),
    // Structurally bind each target_kind to exactly its columns (doc 31 §3) so a
    // malformed target can't persist: national → all target payload NULL; radius →
    // lat/lon/radius_mi present, mileage in [5,250], admin columns NULL; admin →
    // level + a non-empty fips[] present, radius columns NULL.
    check(
      "ad_creatives_target_shape",
      sql`
        (
          ${t.targetKind} = 'national'
          AND ${t.targetLat} IS NULL AND ${t.targetLon} IS NULL AND ${t.targetRadiusMi} IS NULL
          AND ${t.targetAdminLevel} IS NULL AND ${t.targetAdminFips} IS NULL
        ) OR (
          ${t.targetKind} = 'radius'
          AND ${t.targetLat} IS NOT NULL AND ${t.targetLon} IS NOT NULL
          AND ${t.targetRadiusMi} IS NOT NULL AND ${t.targetRadiusMi} BETWEEN 5 AND 250
          AND ${t.targetAdminLevel} IS NULL AND ${t.targetAdminFips} IS NULL
        ) OR (
          ${t.targetKind} = 'admin'
          AND ${t.targetAdminLevel} IS NOT NULL
          AND ${t.targetAdminFips} IS NOT NULL AND array_length(${t.targetAdminFips}, 1) >= 1
          AND ${t.targetLat} IS NULL AND ${t.targetLon} IS NULL AND ${t.targetRadiusMi} IS NULL
        )
      `,
    ),
  ],
);

// Append-only audit of every creative status transition. Mirrors
// sar_org_status_log: rows are never updated or deleted; fromStatus is null for the
// initial submit; note carries the operator's reject reason / change request;
// actorUserId set null on deletion so history outlives the operator account.
export const adCreativeStatusLog = pgTable(
  "ad_creative_status_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => adCreatives.id, { onDelete: "cascade" }),
    action: adCreativeAction("action").notNull(),
    fromStatus: adCreativeStatus("from_status"),
    toStatus: adCreativeStatus("to_status").notNull(),
    note: text("note"),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  // History is always read per-creative, newest first; index creative_id.
  (t) => [index("ad_creative_status_log_creative_id_idx").on(t.creativeId)],
);

// Pending advertiser-team invitations. Mirrors org_invitations exactly: we store
// only a SHA-256 hash of the token (plaintext lives solely in the emailed link),
// TTL 14 days, acceptedAt marks it spent. A DB read can't be replayed into an
// advertiser-team membership.
export const advertiserInvitations = pgTable(
  "advertiser_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertiserAccounts.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: advertiserRole("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  // The members page lists an advertiser's invitations; index advertiser_id.
  (t) => [index("advertiser_invitations_advertiser_id_idx").on(t.advertiserId)],
);

// ---------------------------------------------------------------------------
// Restriction review requests (docs/plans/32; AvServ contract restrictions.md).
// AvServ is the system of record for the restriction itself; the portal keeps
// only the user's review request (free text that stays off the safety nodes)
// and an append-only log of every action on it.

export const restrictionReviewStatus = pgEnum("restriction_review_status", [
  "open",
  "upheld",
  "lifted",
  // The restriction was already lifted elsewhere (the AvServ CLI) when staff
  // reached the request.
  "closed",
]);

export const restrictionReviewAction = pgEnum("restriction_review_action", [
  "submitted",
  "upheld",
  "lifted",
  "closed",
]);

export const restrictionReviewRequests = pgTable(
  "restriction_review_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The AvServ account and restriction as they were when the user asked. Not
    // foreign keys: both live in AvServ (contract §1), never in this DB.
    avservAccountId: uuid("avserv_account_id").notNull(),
    restrictionId: uuid("restriction_id").notNull(),
    // Minted by the page per render, so a double submit is one request.
    submissionKey: uuid("submission_key").notNull().unique(),
    message: text("message").notNull(),
    status: restrictionReviewStatus("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Staff-only, like AvServ's liftNote: never shown to the user.
    decisionNote: text("decision_note"),
  },
  (t) => [
    // One open request per restriction: a second ask while one is pending is
    // "already under review", not a new row.
    uniqueIndex("restriction_review_requests_one_open")
      .on(t.restrictionId)
      .where(sql`status = 'open'`),
    // The staff queue lists by status, oldest first.
    index("restriction_review_requests_status_created_idx").on(t.status, t.createdAt),
    index("restriction_review_requests_user_id_idx").on(t.userId),
  ],
);

export const restrictionReviewLog = pgTable(
  "restriction_review_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => restrictionReviewRequests.id, { onDelete: "cascade" }),
    action: restrictionReviewAction("action").notNull(),
    note: text("note"),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // History is read per request, newest first.
  (t) => [index("restriction_review_log_request_id_idx").on(t.requestId)],
);

// ---------------------------------------------------------------------------
// Portal announcements (docs/runbook.md "Announcements"): staff-written notices
// shown as a banner on signed-in portal pages, optionally scheduled and
// targeted by audience. Planned maintenance of the whole portal uses the Global
// Config switch instead (lib/maintenance/portal-switch.ts), since this table is
// unreachable when the database is down.

export const announcementSeverity = pgEnum("announcement_severity", [
  "info",
  "maintenance",
  "incident",
]);

// Audiences overlap: a SAR member is also "everyone", and a SAR org admin is
// also a SAR member. "explorer" is a signed-in user with no SAR, advertiser or
// staff role (lib/announcements/announcements.ts).
export const announcementAudience = pgEnum("announcement_audience", [
  "everyone",
  "explorer",
  "sar",
  "sar_admin",
  "advertiser",
  "staff",
]);

export const announcementAction = pgEnum("announcement_action", ["created", "ended"]);

export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    message: text("message").notNull(),
    severity: announcementSeverity("severity").notNull(),
    audiences: announcementAudience("audiences").array().notNull(),
    // Null start = from creation; null end = until ended by hand.
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    // Set when staff end it early; the scheduled endsAt is kept as written.
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // Every portal page asks "what's live now": only rows not ended by hand.
  (t) => [index("announcements_live_idx").on(t.endsAt).where(sql`ended_at IS NULL`)],
);

export const announcementLog = pgTable(
  "announcement_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    announcementId: uuid("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    action: announcementAction("action").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("announcement_log_announcement_id_idx").on(t.announcementId)],
);

// Each scheduled job's last successful run (lib/cron/watch.ts). The cron watch
// reads it once a day to catch a job that stopped running, so the portal needs
// only one Sentry cron monitor (the watch's own). watched_since is when the
// watch first knew of the job, so a job added today isn't called late.
export const cronRuns = pgTable("cron_runs", {
  job: text("job").primaryKey(),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  watchedSince: timestamp("watched_since", { withTimezone: true }).defaultNow().notNull(),
});
