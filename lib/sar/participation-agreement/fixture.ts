import type { ParticipationAgreement } from "./types";

// E2E-only stand-in while nothing is published, labelled as a test on its face
// so it can never pass for the real Agreement. Reachable only with
// E2E_AGREEMENT_FIXTURE=1 against the mock AvServ (lib/agreement does the same
// for the AvAI user agreement). Env-free, so the Playwright specs can read it.
export const E2E_FIXTURE_PARTICIPATION_AGREEMENT: ParticipationAgreement = {
  version: 1,
  text:
    "# TEST FIXTURE: not an agreement\n\n" +
    "This text exists only for the portal's automated end-to-end tests. It has no legal " +
    "effect and is never shown in production.\n\n" +
    "## Section one\n\nPlaceholder paragraph naming «Team name».\n",
  assent: "TEST FIXTURE: I confirm this test text for «Team name».",
};
