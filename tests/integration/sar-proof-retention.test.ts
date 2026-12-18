import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Migration 0049 (AvServ plan 81 P5) against real Postgres: legal holds are
// records (never deleted, set once, released once), one open hold per kind,
// the proof-deletion record is append-only, and the proof checks allow an
// org whose files retention deleted. Then the retention runs over real SQL:
// proof goes on its clock unless a retention hold is open, and the alert
// retention leaves a held org's records alone. Blob is mocked; the SQL is real.
//
// INTEGRATION_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55432/postgres pnpm test:integration

const url = process.env.INTEGRATION_DATABASE_URL;
if (!url) throw new Error("Set INTEGRATION_DATABASE_URL to a local PostGIS database.");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`Refusing non-local INTEGRATION_DATABASE_URL host ${host}.`);

const h = vi.hoisted(() => ({ deleted: [] as string[] }));
vi.mock("@/lib/blob/upload", () => ({ deleteProofDoc: (u: string) => (h.deleted.push(u), Promise.resolve()) }));

const dbName = `proofret_it_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const admin = postgres(url, { max: 1, onnotice: () => {} });
const testUrl = Object.assign(new URL(url), { pathname: `/${dbName}` }).toString();
let sql: postgres.Sql;
let proof: typeof import("@/lib/sar/proof-retention");
let retention: typeof import("@/lib/sar/retention");
let creatorId: string;

const NOW = new Date("2027-06-01T12:00:00Z");

async function org(name: string, status: string, enteredAt: string | null): Promise<string> {
  const [o] = await sql<{ id: string }[]>`
    INSERT INTO sar_orgs (name, contact_name, contact_email, operating_status, proof_doc_url, authority_doc_url, created_by_user_id, status)
    VALUES (${name}, 'Lead', 'lead@sar.org', 'county_sar', ${`blob://${name}/proof`}, ${`blob://${name}/authority`}, ${creatorId}, ${status}::sar_org_status)
    RETURNING id`;
  if (enteredAt) {
    await sql`INSERT INTO sar_org_status_log (org_id, action, to_status, created_at)
              VALUES (${o!.id}, ${status === "rejected" ? "rejected" : "withdrawn"}::sar_org_action, ${status}::sar_org_status, ${enteredAt}::timestamptz)`;
  }
  return o!.id;
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code;
  }
};

beforeAll(async () => {
  await admin.unsafe(`CREATE DATABASE ${dbName}`);
  sql = postgres(testUrl, { max: 2, onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder: "lib/db/migrations" });
  const [u] = await sql<{ id: string }[]>`INSERT INTO users (email) VALUES ('staff@rmdig.ai') RETURNING id`;
  creatorId = u!.id;
  process.env.DATABASE_URL = testUrl;
  proof = await import("@/lib/sar/proof-retention");
  retention = await import("@/lib/sar/retention");
}, 120_000);

afterAll(async () => {
  await sql?.end();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

describe("0049 legal holds and proof-deletion records", () => {
  it("keeps a hold as a record: one open per kind, set once, released once, never deleted", async () => {
    const o = await org("holds", "approved", null);
    const [hold] = await sql<{ id: string }[]>`
      INSERT INTO sar_legal_holds (org_id, kind, reason, set_by_user_id) VALUES (${o}, 'retention', 'letter', ${creatorId}) RETURNING id`;
    // A second open retention hold is refused; an erasure hold alongside it isn't.
    expect(await code(sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${o}, 'retention', 'again')`)).toBe("23505");
    expect(await code(sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${o}, 'erasure', 'subpoena')`)).toBe("ok");
    expect(await code(sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${o}, 'erasure', '  ')`)).toBe("23514");

    expect(await code(sql`UPDATE sar_legal_holds SET reason = 'changed' WHERE id = ${hold!.id}`)).toBe("23514");
    expect(await code(sql`DELETE FROM sar_legal_holds WHERE id = ${hold!.id}`)).toBe("23514");
    // A release needs its reason.
    expect(await code(sql`UPDATE sar_legal_holds SET released_at = now() WHERE id = ${hold!.id}`)).toBe("23514");
    expect(await code(sql`UPDATE sar_legal_holds SET released_at = now(), release_reason = 'closed', released_by_user_id = ${creatorId} WHERE id = ${hold!.id}`)).toBe("ok");
    expect(await code(sql`UPDATE sar_legal_holds SET release_reason = 'other' WHERE id = ${hold!.id}`)).toBe("23514");
    // Released, the kind can be held again.
    expect(await code(sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${o}, 'retention', 'new letter')`)).toBe("ok");
    // Deleting the account that set or released it only forgets who.
    const [other] = await sql<{ id: string }[]>`INSERT INTO users (email) VALUES ('gone@rmdig.ai') RETURNING id`;
    await sql`INSERT INTO sar_legal_holds (org_id, kind, reason, set_by_user_id) SELECT ${await org("holds2", "approved", null)}, 'erasure', 'x', ${other!.id}`;
    expect(await code(sql`DELETE FROM users WHERE id = ${other!.id}`)).toBe("ok");
  });

  it("allows an org with its proof deleted, but only with both files gone", async () => {
    const o = await org("cleared", "rejected", null);
    expect(await code(sql`UPDATE sar_orgs SET proof_doc_url = NULL WHERE id = ${o}`)).toBe("23514");
    expect(await code(sql`UPDATE sar_orgs SET proof_doc_url = NULL, proof_deleted_at = now() WHERE id = ${o}`)).toBe("23514");
    expect(await code(sql`UPDATE sar_orgs SET proof_doc_url = NULL, authority_doc_url = NULL, proof_deleted_at = now() WHERE id = ${o}`)).toBe("ok");
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO sar_proof_deletions (org_id, file, reason, clock_started_at, deleted_at) VALUES (${o}, 'organization', 'rejected', now(), now()) RETURNING id`;
    expect(await code(sql`UPDATE sar_proof_deletions SET reason = 'agreement_ended' WHERE id = ${row!.id}`)).toBe("23514");
    expect(await code(sql`DELETE FROM sar_proof_deletions WHERE id = ${row!.id}`)).toBe("23514");
  });
});

describe("runProofRetention (real schema)", () => {
  it("deletes due proof, keeps what isn't due or is held, and records each file", async () => {
    const due = await org("due", "rejected", "2026-05-01T00:00:00Z");
    const young = await org("young", "rejected", "2026-07-01T00:00:00Z");
    const ended = await org("ended", "withdrawn", "2024-05-01T00:00:00Z");
    const held = await org("held", "withdrawn", "2024-01-01T00:00:00Z");
    await sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${held}, 'retention', 'litigation')`;
    // An erasure hold doesn't stop proof retention.
    await sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${due}, 'erasure', 'subpoena')`;
    const noClock = await org("noclock", "rejected", null);
    await org("suspended", "suspended", null);

    h.deleted = [];
    const summary = await proof.runProofRetention(NOW);
    // The earlier tests' orgs are approved or already cleared, so not read.
    expect(summary).toMatchObject({ due: 3, orgsDeleted: 2, filesDeleted: 4, heldSkipped: 1, failed: 0, noClock: 1 });
    expect(h.deleted.sort()).toEqual(["blob://due/authority", "blob://due/proof", "blob://ended/authority", "blob://ended/proof"]);

    const rows = await sql<{ name: string; proof_doc_url: string | null; proof_deleted_at: string | Date | null }[]>`
      SELECT name, proof_doc_url, proof_deleted_at FROM sar_orgs WHERE id IN (${due}, ${young}, ${ended}, ${held}, ${noClock}) ORDER BY name`;
    expect(rows.map((r) => [r.name, r.proof_doc_url === null, r.proof_deleted_at === null ? null : new Date(r.proof_deleted_at).toISOString()])).toEqual([
      ["due", true, NOW.toISOString()],
      ["ended", true, NOW.toISOString()],
      ["held", false, null],
      ["noclock", false, null],
      ["young", false, null],
    ]);
    const recs = await sql<{ file: string; reason: string }[]>`
      SELECT file, reason FROM sar_proof_deletions WHERE org_id IN (${due}, ${ended}) ORDER BY reason::text, file::text`;
    expect(recs).toEqual([
      { file: "authority", reason: "agreement_ended" },
      { file: "organization", reason: "agreement_ended" },
      { file: "authority", reason: "rejected" },
      { file: "organization", reason: "rejected" },
    ]);

    // A second run deletes nothing more.
    h.deleted = [];
    expect(await proof.runProofRetention(NOW)).toMatchObject({ orgsDeleted: 0, heldSkipped: 1 });
    expect(h.deleted).toEqual([]);
  });
});

describe("runSarRetention with a retention hold (real schema)", () => {
  it("leaves a held org's records and counts them; deletes the rest", async () => {
    const free = await org("free", "approved", null);
    const kept = await org("kept", "approved", null);
    await sql`INSERT INTO sar_legal_holds (org_id, kind, reason) VALUES (${kept}, 'retention', 'litigation')`;
    for (const o of [free, kept]) {
      await sql`INSERT INTO sar_alert_view_log (org_id, user_id, alert_ids, viewed_at) VALUES (${o}, ${creatorId}, ${['a']}, ${"2025-01-01T00:00:00Z"}::timestamptz)`;
    }
    const r = await retention.runSarRetention(NOW);
    expect(r.viewLogsDeleted).toBe(1);
    expect(r.heldOrgs).toBeGreaterThanOrEqual(1);
    expect(r.heldRowsSkipped).toBe(1);
    expect((await sql`SELECT org_id FROM sar_alert_view_log`).map((x) => x.org_id)).toEqual([kept]);
  });
});
