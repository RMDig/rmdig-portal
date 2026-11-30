import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// /account/delete is the store listings' delete-account URL. The stores ask
// that page to say what is kept after a deletion and for how long (AvApp doc
// 41 PB-13), in step with /privacy and docs/legal/portal-data-inventory.md.

const src = readFileSync(join(process.cwd(), "app", "(public)", "account", "delete", "page.tsx"), "utf8")
  .replace(/&apos;/g, "'")
  .replace(/\s+/g, " ");

describe("/account/delete says what survives a deletion", () => {
  it("names each kept item and its limit", () => {
    expect(src).toContain("What we keep after a deletion");
    expect(src).toContain("we keep the number and the fact that it opted out, with no time limit");
    expect(src).toContain("a closed account record with no name or email address");
    expect(src).toContain("the team's membership history keeps a copy of your email address");
    expect(src).toContain("deleted data can stay in our encrypted backups for up to 30 days");
  });

  it("matches /privacy on backups and opt-outs", () => {
    const privacy = readFileSync(join(process.cwd(), "app", "(public)", "privacy", "page.tsx"), "utf8").replace(/\s+/g, " ");
    expect(privacy).toContain("30 days, then deleted");
    expect(privacy).toContain("Retained indefinitely as a suppression list");
  });

  it("doesn't list capture metadata as server data (it stays on the phone)", () => {
    expect(src).not.toMatch(/telemetry, capture metadata/);
    expect(src).toContain("Photos and capture details you recorded with AvAI live on your device");
  });
});
