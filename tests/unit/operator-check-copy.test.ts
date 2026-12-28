import { describe, expect, it } from "vitest";

import { OPERATOR_CHECK_CONSENT_FORM, OPERATOR_CHECK_SAMPLES } from "@/lib/legal/operator-check-copy";

// rmdig.ai/sms/operator-check is the program-details page the operator check's
// toll-free verification cites. Its quoted messages must be the filed samples,
// character for character (avserv-ops docs/a2p/switch-tfv-submission.md, which
// takes them from AvServ internal/opswitch/testdata/messages.golden).

describe("operator check samples (filed with the toll-free verification)", () => {
  it("match the filing verbatim", () => {
    expect(OPERATOR_CHECK_SAMPLES).toEqual({
      operatorPing:
        "AvAI ops: no sign of you for 1 day(s). If you're OK, reply OK 4821. To pause checks, reply AWAY 7d 4821. - RMDig",
      successorDay5:
        "AvAI ops: Jane Doe has not responded for 5 days. Please try to reach them. Reply ACK 9034 once you have. - RMDig",
      successorDay7:
        "AvAI ops: Jane Doe silent 7 days. AvAI users now see a team-unavailable notice. Please open your sealed envelope. Reply ACK 9034. - RMDig",
      standDown: "AvAI ops: Jane Doe is back in touch. No action needed. Thank you. - RMDig",
      enrollmentTest: "AvAI ops: test message from the operator check. No action needed. - RMDig",
    });
  });

  it("are single GSM-7-safe lines with no links", () => {
    for (const text of Object.values(OPERATOR_CHECK_SAMPLES)) {
      expect(text).toMatch(/^[\x20-\x7e]+$/);
      expect(text).not.toMatch(/https?:|www\.|\.ai\b|\.com\b/i);
    }
  });
});

describe("operator check consent form", () => {
  it("is the blank form: names the sender and STOP/HELP, holds no personal data", () => {
    expect(OPERATOR_CHECK_CONSENT_FORM).toContain("Rocky Mountain Digerati, LLC");
    expect(OPERATOR_CHECK_CONSENT_FORM).toContain("Message and data rates may apply.");
    expect(OPERATOR_CHECK_CONSENT_FORM).toContain("Reply STOP at any time to opt out");
    expect(OPERATOR_CHECK_CONSENT_FORM).toContain("Text HELP for help");
    expect(OPERATOR_CHECK_CONSENT_FORM).toMatch(/Name: _+ {3}Mobile: _+/);
    expect(OPERATOR_CHECK_CONSENT_FORM).not.toMatch(/\+?1?[ (-]*\d{3}[) -]*\d{3}[ -]*\d{4}/);
  });
});
