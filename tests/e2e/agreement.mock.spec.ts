import { expect, test } from "@playwright/test";

import { E2E_FIXTURE_AGREEMENT } from "../../lib/agreement/fixture";
import { PINNED_AGREEMENT } from "../../lib/agreement/pinned";
import { signIn } from "./helpers";

// AvAI web onboarding (docs/plans/31; AvServ contract account_agreement.md rev
// 2 §4) against the hermetic mock AvServ: names → the agreement text → scroll
// to the end → tick → I agree → the account shows as set up. The page renders
// the pinned version, or the labelled E2E fixture (E2E_AGREEMENT_FIXTURE, set by
// playwright.config) while nothing is pinned.
const shown = PINNED_AGREEMENT ?? E2E_FIXTURE_AGREEMENT;
test.skip(
  !(process.env.AVSERV_BASE_URL || "mock://localhost").startsWith("mock://"),
  "agreement E2E runs only against AVSERV_BASE_URL=mock://*",
);

test.describe("AvAI agreement (mock AvServ)", () => {
  test("a signed-in user sets their names and accepts the agreement", async ({ page }) => {
    await signIn(page);

    await page.goto("/settings");
    await expect(page.getByText("AvAI account", { exact: true })).toBeVisible();

    await page.goto("/settings/agreement");
    await expect(page.getByRole("heading", { name: "AvAI user agreement", exact: true })).toBeVisible();
    await expect(page.getByText(/Test fixture for automated tests/)).toHaveCount(PINNED_AGREEMENT ? 0 : 1);

    // The mock keeps state for the server's lifetime, so a Playwright retry
    // against the same server finds the acceptance already recorded — which is
    // itself the idempotent outcome; assert it and stop.
    if (await page.getByText(/You accepted this agreement/).isVisible()) {
      await expect(page.getByRole("button", { name: "I agree" })).toHaveCount(0);
      return;
    }

    // The seeded persona's portal name ("E2E Device Link") has digits, so it
    // must NOT be prefilled as the alert name (plan 31 D1).
    await expect(page.getByLabel("Name on your alerts")).toHaveValue("");

    await page.getByLabel("Legal name").fill("Jane Q. Public");
    await page.getByLabel("Name on your alerts").fill("Jane");
    // The end-of-text marker AgreementForm watches to record presentedInFull.
    await page.locator("article > div[aria-hidden='true']").scrollIntoViewIfNeeded();
    for (const a of shown.attestations) await page.getByLabel(a.text).check();
    await page.getByLabel(shown.assent.text).check();
    await expect(page.getByRole("button", { name: "I agree" })).toBeEnabled();
    await page.getByRole("button", { name: "I agree" }).click();

    await expect(page.getByText("Agreement accepted. Your AvAI account is set up.")).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByText(/^Set up on /)).toBeVisible();
    await expect(page.getByText(`${shown.version} accepted`, { exact: false })).toBeVisible();
  });
});
