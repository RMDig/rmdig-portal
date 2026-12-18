import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { composeAgreement, scheduleARows, TEAM_NAME_TOKEN, type ScheduleAFacts } from "@/lib/sar/participation-agreement/compose";
import { E2E_FIXTURE_PARTICIPATION_AGREEMENT } from "@/lib/sar/participation-agreement/fixture";
import { PUBLISHED_PARTICIPATION_AGREEMENT } from "@/lib/sar/participation-agreement/published";

// What a team's signer is shown, and so what the fingerprint covers (AvServ
// plan 81 §4): the Agreement with the team's name, Schedule A from the team's
// details, and the sentence beside the box.

const facts: ScheduleAFacts = {
  name: "Summit SAR",
  orgType: "sar_team",
  operatingStatus: "county_sar",
  operatingStatusOther: null,
  contactName: "Ana Rivera",
  contactEmail: "ana@summit.test",
  contactPhone: "+19705550100",
  acceptanceMode: "confirm_first",
  maxActiveCheckouts: 40,
  oncallEmail: "oncall@summit.test",
  oncallEmailVerified: true,
  terms: { version: 3, capabilities: [{ name: "checkout_alerts", channels: ["portal", "email"] }, { name: "named_to_contacts", channels: [] }] },
};
const answer = (rows: ReturnType<typeof scheduleARows>, item: string) => rows.find((r) => r.item === item)?.answer;

describe("scheduleARows", () => {
  it("fills Schedule A from the team's details and its latest published terms", () => {
    const rows = scheduleARows(facts);
    expect(rows.slice(0, 7)).toEqual([
      { item: "Organization name", answer: "Summit SAR" },
      { item: "Type", answer: "Search and rescue team" },
      { item: "Operating status", answer: "County search & rescue" },
      { item: "Contact person, email, phone", answer: "Ana Rivera, ana@summit.test, +19705550100" },
      { item: "Service area", answer: "Drawn in the portal" },
      { item: "Approval mode", answer: "Confirm-first" },
      { item: "Limit of open check-outs", answer: "40" },
    ]);
    expect(answer(rows, "Missed check-ins from users who added the team")).toBe("Yes (terms version 3)");
    expect(answer(rows, "Send Help from users who added the team")).toBe("No (terms version 3)");
    expect(answer(rows, "Being named in a contact's alert, with your public number")).toBe("Yes (terms version 3)");
    // Not offered yet, so not asked.
    expect(answer(rows, "The anonymised area map on the portal")).toBeUndefined();
    expect(rows.at(-1)).toEqual({ item: "Mailbox for alert emails", answer: "oncall@summit.test (verified)" });
  });

  it("says plainly what's missing or described", () => {
    const rows = scheduleARows({
      ...facts,
      orgType: "ski_patrol",
      operatingStatus: "other",
      operatingStatusOther: "Employed by Copper Mountain",
      contactPhone: null,
      acceptanceMode: "open",
      maxActiveCheckouts: null,
      oncallEmail: null,
      terms: null,
    });
    expect(answer(rows, "Type")).toBe("Ski patrol");
    expect(answer(rows, "Operating status")).toBe("Other (Employed by Copper Mountain)");
    expect(answer(rows, "Contact person, email, phone")).toBe("Ana Rivera, ana@summit.test, no phone given");
    expect(answer(rows, "Approval mode")).toBe("Open");
    expect(answer(rows, "Limit of open check-outs")).toBe("None");
    expect(answer(rows, "Missed check-ins from users who added the team")).toBe("No published terms yet");
    expect(answer(rows, "Mailbox for alert emails")).toBe("None");
    expect(answer(scheduleARows({ ...facts, oncallEmailVerified: false }), "Mailbox for alert emails")).toBe("oncall@summit.test (not verified yet)");
  });
});

describe("composeAgreement", () => {
  const agreement = { version: 4, text: `# Agreement\r\n\r\nBetween RMDig and ${TEAM_NAME_TOKEN}.\r\n\r\n`, assent: `I bind ${TEAM_NAME_TOKEN}.` };
  const schedule = [
    { item: "Organization name", answer: "Summit SAR" },
    { item: "Type", answer: "Search and rescue team" },
  ];

  it("shows the Agreement with the team's name, then Schedule A, then the sentence beside the box", () => {
    const shown = composeAgreement(agreement, "Summit SAR", schedule);
    expect(shown.body).toBe(
      "# Agreement\n\nBetween RMDig and Summit SAR.\n\n## Schedule A: Team details\n\n- Organization name: Summit SAR\n- Type: Search and rescue team\n",
    );
    expect(shown.assent).toBe("I bind Summit SAR.");
    expect(shown.text).toBe(`${shown.body}\n## Acceptance\n\nI bind Summit SAR.\n`);
  });

  it("gives a different fingerprint for any change the signer would see", () => {
    const hash = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
    const base = hash(composeAgreement(agreement, "Summit SAR", schedule).text);
    expect(hash(composeAgreement(agreement, "Summit SAR", schedule).text)).toBe(base);
    expect(hash(composeAgreement(agreement, "Summit SAR ", schedule).text)).not.toBe(base);
    expect(hash(composeAgreement({ ...agreement, assent: "I agree." }, "Summit SAR", schedule).text)).not.toBe(base);
    expect(hash(composeAgreement(agreement, "Summit SAR", [{ ...schedule[0]!, answer: "Other" }, schedule[1]!]).text)).not.toBe(base);
  });
});

describe("the versions", () => {
  it("publishes none until counsel's text lands (plan 81 P7)", () => {
    expect(PUBLISHED_PARTICIPATION_AGREEMENT).toBeNull();
  });
  it("labels the E2E fixture as a test on its face", () => {
    expect(E2E_FIXTURE_PARTICIPATION_AGREEMENT.text).toMatch(/^# TEST FIXTURE/);
    expect(E2E_FIXTURE_PARTICIPATION_AGREEMENT.assent).toMatch(/^TEST FIXTURE/);
  });
});
