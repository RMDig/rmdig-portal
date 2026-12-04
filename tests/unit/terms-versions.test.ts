import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CURRENT_TERMS, TERMS_VERSIONS } from "@/app/(public)/terms/_versions";

// The ToS in force on a given date is the evidence for what a User Agreement
// acceptance incorporated, so every version stays served at /terms/<date> and
// is never edited. A change to the terms is a new dated file, not an edit.
const terms = join(process.cwd(), "app", "(public)", "terms");
const read = (...p: string[]) => readFileSync(join(terms, ...p), "utf8");

// SHA-256 of each dated file. If one fails, a published version was edited:
// undo the edit and add a new dated version instead.
const FROZEN: Record<string, string> = {
  "2026-11-16": "08c92ec9c7be909b1b4531eef21e45f91cd1f263a0e4f3e6c83671a600ffeaa4",
  "2026-12-08": "efee7d27792a97be1a8a0fa1585e4a3e2a1d9097fdabf145c45409745aeae715",
};

describe("Terms of Service versions", () => {
  it("lists every dated file, newest first, each with a frozen hash", () => {
    const files = readdirSync(join(terms, "_versions"))
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => f.replace(/\.tsx$/, ""));
    const dates = TERMS_VERSIONS.map((v) => v.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect([...files].sort()).toEqual([...dates].sort());
    expect(Object.keys(FROZEN).sort()).toEqual([...dates].sort());
  });

  for (const v of TERMS_VERSIONS) {
    it(`/terms/${v.date} is served and unedited`, () => {
      const src = read("_versions", `${v.date}.tsx`);
      expect(createHash("sha256").update(src).digest("hex")).toBe(FROZEN[v.date]);
      expect(existsSync(join(terms, v.date, "page.tsx"))).toBe(true);
      expect(read(v.date, "page.tsx")).toContain(`from "../_versions/${v.date}"`);
      expect(src).toContain(v.label);
    });
  }

  it("/terms renders the current version and links to the previous ones", () => {
    const page = read("page.tsx");
    expect(page).toContain(`from "./_versions/${CURRENT_TERMS.date}"`);
    expect(page).toContain("<PreviousVersions />");
    expect(read("PreviousVersions.tsx")).toContain("Previous versions");
  });

  it("the current version is counsel's final text: no draft banner or placeholders", () => {
    const src = read("_versions", `${CURRENT_TERMS.date}.tsx`);
    expect(src).toContain(`Effective date: ${CURRENT_TERMS.label}`);
    expect(src).not.toMatch(/DraftBanner|LawyerPlaceholder|\[LAWYER\]/);
  });

  it("every earlier version is marked superseded", () => {
    for (const v of TERMS_VERSIONS.slice(1)) {
      expect(read(v.date, "page.tsx")).toContain("Superseded");
    }
  });
});
