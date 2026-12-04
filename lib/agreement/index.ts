import { env } from "../env";
import { E2E_FIXTURE_AGREEMENT } from "./fixture";
import { PINNED_AGREEMENT } from "./pinned";
import { present, type PresentedAgreement } from "./present";

export * from "./present";
export { E2E_FIXTURE_AGREEMENT } from "./fixture";

// The agreement the portal presents (docs/plans/31 §4). Server-only: callers
// are server components and server actions.

function fixtureSeamOn(): boolean {
  // Both flags, so a stray E2E_AGREEMENT_FIXTURE can never surface test text
  // against a real AvServ.
  return (
    env.E2E_AGREEMENT_FIXTURE === "1" && (env.AVSERV_BASE_URL ?? "").startsWith("mock://")
  );
}

/** The version this build presents, or null when AvServ has published none. */
export function presentedAgreement(): PresentedAgreement | null {
  if (PINNED_AGREEMENT) return present(PINNED_AGREEMENT);
  if (fixtureSeamOn()) return present(E2E_FIXTURE_AGREEMENT, true);
  return null;
}
