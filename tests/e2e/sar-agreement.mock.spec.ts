import { expect, test } from "@playwright/test";

import { E2E_USER, seedOrg, signInAs, signOut, STAFF_USER } from "./helpers";

// The Participation Agreement (AvServ plan 81 §4, P6). A team's admin reads it
// with Schedule A filled in, accepts it with their name and title, and staff
// see checklist item 5 pass in the approvals queue. Runs on the labelled E2E
// fixture text (E2E_AGREEMENT_FIXTURE, mock AvServ only): nothing is published
// until counsel's text lands.
test.skip(
  !(process.env.AVSERV_BASE_URL || "mock://localhost").startsWith("mock://"),
  "The Agreement fixture runs only against the mock-mode CI server (see playwright.config.ts)",
);

test.describe("SAR Participation Agreement (mock)", () => {
  test("a team's admin accepts it for the team, and Approve's item 5 passes", async ({ page }) => {
    const orgName = `E2E Agreement ${Date.now()}`;
    const orgId = await seedOrg(E2E_USER.email, orgName, "pending");

    // The admin is asked to accept it, from every team page.
    await signInAs(page, E2E_USER);
    await page.goto(`/sar/${orgId}/members`);
    await page.getByRole("link", { name: "Read and accept it" }).click();
    await page.waitForURL(`**/sar/${orgId}/agreement`);

    // The fixture text with the team's name, then Schedule A from its details.
    await expect(page.getByRole("heading", { name: "TEST FIXTURE: not an agreement" })).toBeVisible();
    await expect(page.getByText(`Placeholder paragraph naming ${orgName}.`)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Schedule A: Team details" })).toBeVisible();
    await expect(page.getByText(`Organization name: ${orgName}`)).toBeVisible();
    await expect(page.getByText("Operating status: County search & rescue")).toBeVisible();

    // The box is required; the typed name survives the refusal.
    await page.getByLabel("Your full name").fill("Ana Rivera");
    await page.getByLabel("Your title or role in the team").fill("Team leader");
    await page.getByRole("button", { name: "Accept for the team" }).click();
    await expect(page.getByText("Tick the box to confirm.")).toBeVisible();
    await expect(page.getByLabel("Your full name")).toHaveValue("Ana Rivera");

    await page.getByLabel(`TEST FIXTURE: I confirm this test text for ${orgName}.`).check();
    await page.getByRole("button", { name: "Accept for the team" }).click();
    // The page shows the acceptance in place of the form, and the notice goes.
    await expect(page.getByText(/Ana Rivera \(Team leader\) accepted version 1 for your team on/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Accept for the team" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Read and accept it" })).toHaveCount(0);

    // Staff see item 5 pass on the team's row.
    await signOut(page);
    await signInAs(page, STAFF_USER);
    await page.goto("/admin/sar-approvals");
    const row = page.locator("li").filter({ hasText: orgName });
    await expect(row.getByText("Version 1 accepted by Ana Rivera, Team leader")).toBeVisible();
  });
});
