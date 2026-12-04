// Every published version of the Terms of Service, newest first. The User
// Agreement incorporates ToS headings by reference and acceptance hashes cover
// only the agreement, so the ToS in force on a given date is the evidence:
// each version stays served at /terms/<date>, never edited. A change is a new
// dated file in this folder, added at the top of this list.
export type TermsVersion = {
  // The URL segment under /terms, and the date the version took effect.
  date: string;
  label: string;
};

export const TERMS_VERSIONS = [
  { date: "2026-12-08", label: "December 8, 2026" },
  { date: "2026-11-16", label: "November 16, 2026" },
] as const satisfies readonly TermsVersion[];

export const CURRENT_TERMS = TERMS_VERSIONS[0];
