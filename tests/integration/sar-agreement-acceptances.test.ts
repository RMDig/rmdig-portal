import { randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Migration 0050 (AvServ plan 81 P6) against real Postgres, from a fresh
// database: an Agreement acceptance is a record (never deleted or changed;
// only an account deletion forgets whose it was), and the portal's acceptance
// and latest-acceptance reads work on the real schema. A test version stands
// in for counsel's text.
//
// INTEGRATION_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55432/postgres pnpm test:integration

const url = process.env.INTEGRATION_DATABASE_URL;
if (!url) throw new Error("Set INTEGRATION_DATABASE_URL to a local PostGIS database.");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`Refusing non-local INTEGRATION_DATABASE_URL host ${host}.`);

const h = vi.hoisted(() => ({ agreement: { version: 1, text: "# Test Agreement\n\nWith «Team name».", assent: "I bind «Team name»." } }));
vi.mock("@/lib/sar/participation-agreement/published", () => ({
  get PUBLISHED_PARTICIPATION_AGREEMENT() {
    return h.agreement;
  },
}));

const dbName = `agree_it_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const admin = postgres(url, { max: 1, onnotice: () => {} });
const testUrl = Object.assign(new URL(url), { pathname: `/${dbName}` }).toString();
let sql: postgres.Sql;
let lib: typeof import("@/lib/sar/participation-agreement");
let accept: typeof import("@/lib/sar/participation-agreement/accept");
let userId: string;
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
  const [u] = await sql<{ id: string }[]>`INSERT INTO users (email) VALUES ('lead@sar.org') RETURNING id`;
  userId = u!.id;
  const orgs = await sql<{ id: string }[]>`
    INSERT INTO sar_orgs (name, contact_name, contact_email, operating_status, proof_doc_url, authority_doc_url, created_by_user_id, status)
    VALUES ('Summit SAR', 'Ana', 'ana@summit.test', 'county_sar', 'blob://p', 'blob://a', ${userId}, 'pending'),
           ('Ridge SAR', 'Bo', 'bo@ridge.test', 'volunteer_group', 'blob://p', NULL, ${userId}, 'withdrawn')
    RETURNING id`;
  orgA = orgs[0]!.id;
  orgB = orgs[1]!.id;
  process.env.DATABASE_URL = testUrl;
  lib = await import("@/lib/sar/participation-agreement");
  accept = await import("@/lib/sar/participation-agreement/accept");
}, 120_000);

afterAll(async () => {
  await sql?.end();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function shown(orgId: string) {
  const facts = (await lib.scheduleAFacts(orgId))!;
  const c = lib.composeAgreement(h.agreement, facts.name, lib.scheduleARows(facts));
  return { sha256: lib.sha256Hex(c.text), schedule: lib.scheduleARows(facts) };
}

describe("acceptParticipationAgreement (real schema)", () => {
  it("records exactly the text the signer saw, and the latest acceptance is what Approve reads", async () => {
    const { sha256, schedule } = await shown(orgA);
    const input = { version: 1, sha256, signerName: "Ana Rivera", signerTitle: "Team leader", confirm: "on" as const };
    expect(await accept.acceptParticipationAgreement(orgA, userId, input)).toEqual({ ok: true, version: 1, already: false });
    expect(await accept.acceptParticipationAgreement(orgA, userId, input)).toEqual({ ok: true, version: 1, already: true });
    const rows = await sql`SELECT signer_name, agreement_version, schedule_a, text_sha256 FROM sar_agreement_acceptances WHERE org_id = ${orgA}`;
    expect(rows).toEqual([{ signer_name: "Ana Rivera", agreement_version: 1, schedule_a: schedule, text_sha256: sha256 }]);

    // A withdrawn team has nothing to accept.
    expect(await accept.acceptParticipationAgreement(orgB, userId, { ...input, sha256: (await shown(orgB)).sha256 })).toMatchObject({ code: "not_accepting" });

    let facts = await lib.agreementFacts([orgA, orgB]);
    expect(facts.get(orgA)).toEqual({
      currentVersion: 1,
      accepted: { version: 1, acceptedAt: expect.any(String), signerName: "Ana Rivera", signerTitle: "Team leader" },
    });
    expect(facts.get(orgB)).toEqual({ currentVersion: 1, accepted: null });

    // Version 2 is published: the team is behind until it accepts it.
    h.agreement = { ...h.agreement, version: 2 };
    expect((await lib.agreementFacts([orgA])).get(orgA)).toMatchObject({ currentVersion: 2, accepted: { version: 1 } });
    const v2 = await shown(orgA);
    expect(await accept.acceptParticipationAgreement(orgA, userId, { ...input, version: 2, sha256: v2.sha256, signerName: "Cam Lee" })).toMatchObject({ ok: true });
    facts = await lib.agreementFacts([orgA]);
    expect(facts.get(orgA)).toMatchObject({ currentVersion: 2, accepted: { version: 2, signerName: "Cam Lee" } });
  });
});

describe("0050 sar_agreement_acceptances", () => {
  it("keeps an acceptance as a record: never deleted or changed, the account forgotten on its deletion", async () => {
    const [other] = await sql<{ id: string }[]>`INSERT INTO users (email) VALUES ('gone@sar.org') RETURNING id`;
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO sar_agreement_acceptances (org_id, user_id, signer_name, signer_title, agreement_version, schedule_a, text_sha256)
      VALUES (${orgA}, ${other!.id}, 'Dee', 'Captain', 2, '[]'::jsonb, ${"b".repeat(64)}) RETURNING id`;
    expect(await code(sql`UPDATE sar_agreement_acceptances SET signer_title = 'Chief' WHERE id = ${row!.id}`)).toBe("23514");
    expect(await code(sql`UPDATE sar_agreement_acceptances SET user_id = ${userId} WHERE id = ${row!.id}`)).toBe("23514");
    expect(await code(sql`DELETE FROM sar_agreement_acceptances WHERE id = ${row!.id}`)).toBe("23514");
    expect(await code(sql`DELETE FROM users WHERE id = ${other!.id}`)).toBe("ok");
    expect((await sql`SELECT user_id, signer_name FROM sar_agreement_acceptances WHERE id = ${row!.id}`)[0]).toEqual({ user_id: null, signer_name: "Dee" });
  });

  it("refuses a blank signer, a bad fingerprint and version 0", async () => {
    const ins = (name: string, sha: string, v: number) => sql`
      INSERT INTO sar_agreement_acceptances (org_id, signer_name, signer_title, agreement_version, schedule_a, text_sha256)
      VALUES (${orgA}, ${name}, 'Captain', ${v}, '[]'::jsonb, ${sha})`;
    expect(await code(ins("  ", "c".repeat(64), 1))).toBe("23514");
    expect(await code(ins("Dee", "C".repeat(64), 1))).toBe("23514");
    expect(await code(ins("Dee", "c".repeat(64), 0))).toBe("23514");
  });
});
