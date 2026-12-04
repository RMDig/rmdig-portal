import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CURRENT_TERMS } from "@/app/(public)/terms/_versions";

// The app requires 18+ (AvApp agreement_screen age_18_plus; doc 17 §3.14), so
// /terms and /privacy say so, in counsel's words. /terms is counsel's final
// text (2026-12-08); /privacy is still the HNDM v10.26.26 draft with its
// [LAWYER] slots.

function read(path: string): string {
  return readFileSync(join(process.cwd(), "app", "(public)", path), "utf8")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, " ");
}

function page(name: "privacy"): string {
  return read(join(name, "page.tsx"));
}

describe("the 18+ rule on the public legal pages", () => {
  it("/terms states counsel's minimum-age clauses", () => {
    const src = read(join("terms", "_versions", `${CURRENT_TERMS.date}.tsx`));
    expect(src).toContain(
      "By using our Services, you represent and warrant that you are at least 18 years of age with full legal capacity and authority to enter into these Terms of Service.",
    );
    expect(src).toContain("WHO MUST AFFIRM TO US THAT THEY ARE AT LEAST 18 YEARS OF AGE OR OLDER.");
  });

  it("/privacy Children states counsel's under-18 clause and keeps its placeholder", () => {
    const src = page("privacy");
    expect(src).toContain(
      "AvAI and the rmdig portal are not directed to nor offered to children and young people under the age of 18, and we do not knowingly collect their data.",
    );
    expect(src).toContain("Our customers are required to represent to us that they are 18 years of age or older");
    expect(src).toContain("Final children's-privacy clause");
    expect(src).not.toMatch(/children under 13/);
  });
});
