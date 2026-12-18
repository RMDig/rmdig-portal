import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { operatingStatus, orgType, sarOrgStatus } from "@/lib/db/schema";
import { authorityDocRequired } from "@/lib/sar/authority-doc";

// Proof of authority (migration 0048, AvServ plan 81 D3): the database's
// sar_orgs_authority_when_required says what lib/sar/authority-doc.ts says,
// for every type, operating status and org status, and the migration applies
// over rows like production's (rejected county SAR applications from before
// the field).
//
// Runs the migrations into a fresh, throwaway database on the local server
// and drops it afterwards. Run:
// INTEGRATION_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55432/postgres pnpm test:integration

const url = process.env.INTEGRATION_DATABASE_URL;
if (!url) throw new Error("Set INTEGRATION_DATABASE_URL to a local PostGIS database.");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  throw new Error(`Refusing non-local INTEGRATION_DATABASE_URL host ${host}: integration tests never touch Neon.`);
}

const MIGRATIONS = "lib/db/migrations";
const BEFORE = "0048_sar_authority_doc";
const DEMO_PATROL = "d0000000-0000-4000-8000-0000000000a2"; // lib/preview-demo.ts DEMO.patrol

const dbName = `authority_it_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const admin = postgres(url, { max: 1, onnotice: () => {} });
const testUrl = Object.assign(new URL(url), { pathname: `/${dbName}` }).toString();
let sql: postgres.Sql;
let userId: string;
let partialDir: string;
const preexisting: string[] = [];

// The SQLSTATE a statement fails with, or undefined if it succeeds.
async function code(run: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await run();
    return undefined;
  } catch (err) {
    return (err as { code?: string }).code;
  }
}

const CHECK_VIOLATION = "23514";

/** The migrations folder as it stood before 0048: every file, with the
 *  journal cut off just before it. */
function migrationsBefore(tag: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "migrations-"));
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: Array<{ tag: string }> };
  const cut = journal.entries.findIndex((e) => e.tag === tag);
  if (cut < 0) throw new Error(`no migration ${tag} in the journal`);
  journal.entries = journal.entries.slice(0, cut);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

async function insertOrg(o: {
  orgType: string;
  operatingStatus: string;
  status: string;
  authority: string | null;
  isDrill?: boolean;
}): Promise<void> {
  const drill = o.isDrill ?? false;
  await sql`
    INSERT INTO sar_orgs (name, contact_name, contact_email, operating_status, operating_status_other, proof_doc_url,
                          authority_doc_url, created_by_user_id, status, org_type, is_drill)
    VALUES (${drill ? "Authority DRILL team" : "Authority test"}, 'Lead', 'lead@sar.org', ${o.operatingStatus},
            ${o.operatingStatus === "other" ? "Described" : null}, ${drill ? null : "blob://proof"}, ${o.authority},
            ${userId}, ${o.status}, ${o.orgType}, ${drill})`;
}

beforeAll(async () => {
  await admin.unsafe(`CREATE DATABASE ${dbName}`);
  sql = postgres(testUrl, { max: 2, onnotice: () => {} });

  // Production before 0048: rejected county SAR applications with no proof of
  // authority (there was no such field), which the new CHECK must accept.
  partialDir = migrationsBefore(BEFORE);
  await migrate(drizzle(sql), { migrationsFolder: partialDir });
  const [u] = await sql<{ id: string }[]>`INSERT INTO users (email) VALUES ('lead@sar.org') RETURNING id`;
  userId = u!.id;
  for (let i = 0; i < 3; i++) {
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO sar_orgs (name, contact_name, contact_email, operating_status, proof_doc_url, created_by_user_id, status)
      VALUES (${`Test ${i}`}, 'Lead', 'lead@sar.org', 'county_sar', 'blob://proof', ${userId}, 'rejected') RETURNING id`;
    preexisting.push(row!.id);
  }
  // The preview demo patrol, seeded approved before the field existed.
  await sql`
    INSERT INTO sar_orgs (id, name, contact_name, contact_email, operating_status, org_type, proof_doc_url, created_by_user_id, status)
    VALUES (${DEMO_PATROL}, 'Demo Ski Patrol (sample, not a real patrol)', 'Lead', 'lead@sar.org', 'volunteer_group', 'ski_patrol',
            'https://example.invalid/preview-demo-proof.pdf', ${userId}, 'approved')`;

  await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });
}, 60_000);

afterAll(async () => {
  await sql?.end();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (partialDir) rmSync(partialDir, { recursive: true, force: true });
});

describe("sar_orgs_authority_when_required (Postgres)", () => {
  it("gives the preview demo patrol its placeholder, so preview databases migrate", async () => {
    const [row] = await sql<{ url: string | null }[]>`SELECT authority_doc_url AS url FROM sar_orgs WHERE id = ${DEMO_PATROL}`;
    expect(row!.url).toBe("https://example.invalid/preview-demo-authority.pdf");
  });

  it("applies over rejected county SAR applications that have no proof of authority, and keeps them", async () => {
    const rows = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sar_orgs WHERE id = ANY(${preexisting}) AND authority_doc_url IS NULL`;
    expect(rows[0]!.n).toBe(3);
    // They still update (a later retention stamp, for instance).
    expect(await code(() => sql`UPDATE sar_orgs SET review_note = 'kept' WHERE id = ANY(${preexisting})`)).toBeUndefined();
  });

  it("matches authorityDocRequired for every type and operating status, while under review or live", async () => {
    const live = sarOrgStatus.enumValues.filter((s) => s !== "rejected" && s !== "withdrawn");
    for (const type of orgType.enumValues) {
      for (const op of operatingStatus.enumValues) {
        for (const status of live) {
          const required = authorityDocRequired({ orgType: type, operatingStatus: op });
          const without = await code(() => insertOrg({ orgType: type, operatingStatus: op, status, authority: null }));
          expect([type, op, status, without]).toEqual([type, op, status, required ? CHECK_VIOLATION : undefined]);
          expect(await code(() => insertOrg({ orgType: type, operatingStatus: op, status, authority: "blob://a" }))).toBeUndefined();
        }
      }
    }
  });

  it("needs none once rejected or withdrawn, nor ever for a drill team", async () => {
    for (const status of ["rejected", "withdrawn"]) {
      expect(await code(() => insertOrg({ orgType: "ski_patrol", operatingStatus: "other", status, authority: null }))).toBeUndefined();
    }
    expect(
      await code(() => insertOrg({ orgType: "sar_team", operatingStatus: "county_sar", status: "approved", authority: null, isDrill: true })),
    ).toBeUndefined();
  });

  it("refuses moving a live county SAR team's application into a status that needs one, without it", async () => {
    // No path reopens a rejected application today; if one is ever built, the
    // database still refuses it without the document.
    expect(await code(() => sql`UPDATE sar_orgs SET status = 'pending' WHERE id = ${preexisting[0]!}`)).toBe(CHECK_VIOLATION);
  });
});
