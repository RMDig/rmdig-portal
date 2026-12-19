import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Migration 0051 (AvServ plan 81, Application Part 2) against real Postgres,
// from a fresh database: a declaration is a record (never deleted or changed;
// only an account deletion forgets whose it was), and the portal's record and
// read helpers work on the real schema.
//
// INTEGRATION_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55432/postgres pnpm test:integration

const url = process.env.INTEGRATION_DATABASE_URL;
if (!url) throw new Error("Set INTEGRATION_DATABASE_URL to a local PostGIS database.");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`Refusing non-local INTEGRATION_DATABASE_URL host ${host}.`);

const dbName = `decl_it_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const admin = postgres(url, { max: 1, onnotice: () => {} });
const testUrl = Object.assign(new URL(url), { pathname: `/${dbName}` }).toString();
let sql: postgres.Sql;
let lib: typeof import("@/lib/sar/declarations");
let wording: typeof import("@/lib/sar/application-declaration");
let applicant: string;
let other: string;
let orgA: string;
let orgB: string;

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
  const users = await sql<{ id: string }[]>`
    INSERT INTO users (email) VALUES ('lead@sar.org'), ('second@sar.org') RETURNING id`;
  applicant = users[0]!.id;
  other = users[1]!.id;
  const orgs = await sql<{ id: string }[]>`
    INSERT INTO sar_orgs (name, contact_name, contact_email, operating_status, proof_doc_url, authority_doc_url, created_by_user_id, status)
    VALUES ('Summit SAR', 'Ana', 'ana@summit.test', 'county_sar', 'blob://p', 'blob://a', ${applicant}, 'pending'),
           ('Ridge SAR', 'Bo', 'bo@ridge.test', 'volunteer_group', 'blob://p', NULL, ${applicant}, 'pending')
    RETURNING id`;
  orgA = orgs[0]!.id;
  orgB = orgs[1]!.id;
  process.env.DATABASE_URL = testUrl;
  lib = await import("@/lib/sar/declarations");
  wording = await import("@/lib/sar/application-declaration");
}, 120_000);

afterAll(async () => {
  await sql?.end();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

describe("application declarations (real schema)", () => {
  it("records the wording as shown, and the latest declaration is what staff see", async () => {
    const { db } = await import("@/lib/db");
    await lib.recordDeclaration(db, { orgId: orgA, userId: applicant, occasion: "submitted", applicantRole: "Team leader" });
    await sql`SELECT pg_sleep(0.01)`;
    await lib.recordDeclaration(db, { orgId: orgA, userId: other, occasion: "resubmitted", applicantRole: "Board president" });

    const latest = await lib.latestDeclarations([orgA, orgB]);
    expect(latest.has(orgB)).toBe(false); // applied before declarations were recorded
    expect(latest.get(orgA)).toMatchObject({
      applicantRole: "Board president",
      occasion: "resubmitted",
      applicantEmail: "second@sar.org",
      declarationVersion: wording.APPLICATION_DECLARATION.version,
      declarationText: wording.declarationText(wording.APPLICATION_DECLARATION),
    });

    // Each admin's own last role fills their resubmit form.
    expect(await lib.lastApplicantRole(orgA, applicant)).toBe("Team leader");
    expect(await lib.lastApplicantRole(orgA, other)).toBe("Board president");
    expect(await lib.lastApplicantRole(orgB, applicant)).toBeNull();
  });

  it("never deletes or changes a declaration", async () => {
    const [row] = await sql<{ id: string }[]>`SELECT id FROM sar_application_declarations WHERE org_id = ${orgA} AND occasion = 'resubmitted'`;
    const id = row!.id;
    expect(await code(sql`DELETE FROM sar_application_declarations WHERE id = ${id}`)).toBe("23514");
    for (const change of [
      sql`UPDATE sar_application_declarations SET applicant_role = 'Someone else' WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET declaration_text = 'Other words' WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET declaration_version = 2 WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET occasion = 'submitted' WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET declared_at = now() - interval '1 day' WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET org_id = ${orgB} WHERE id = ${id}`,
      sql`UPDATE sar_application_declarations SET user_id = ${applicant} WHERE id = ${id}`,
    ]) {
      expect(await code(change)).toBe("23514");
    }
  });

  it("forgets only whose declaration it was when the account is deleted", async () => {
    await sql`DELETE FROM users WHERE id = ${other}`;
    const latest = await lib.latestDeclarations([orgA]);
    expect(latest.get(orgA)).toMatchObject({ applicantRole: "Board president", applicantEmail: null });
  });

  it("refuses a blank role, an unknown occasion, blank wording or version 0", async () => {
    const insert = (role: string, occasion: string, text: string, version: number) =>
      sql`INSERT INTO sar_application_declarations (org_id, user_id, occasion, applicant_role, declaration_version, declaration_text)
          VALUES (${orgB}, ${applicant}, ${occasion}, ${role}, ${version}, ${text})`;
    expect(await code(insert("  ", "submitted", "words", 1))).toBe("23514");
    expect(await code(insert("Lead", "approved", "words", 1))).toBe("23514");
    expect(await code(insert("Lead", "submitted", " ", 1))).toBe("23514");
    expect(await code(insert("Lead", "submitted", "words", 0))).toBe("23514");
    expect(await code(insert("Lead", "submitted", "words", 1))).toBe("ok");
  });
});
