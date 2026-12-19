import { expect, test } from "@playwright/test";
import postgres from "postgres";

import { enterServiceArea, signIn } from "./helpers";

// SAR org creation gate (P1.4). Drives the real /sar/new form end-to-end —
// validation, proof-doc upload, the create transaction (org + PostGIS region +
// admin membership + audit row), and the pending page — against the same
// disposable Neon branch the device-link gate uses. AvServ-independent, but
// guarded to mock mode so it rides the always-on CI gate and stays out of the
// operator's live AvServ suite.
test.skip(
  !(process.env.AVSERV_BASE_URL || "mock://localhost").startsWith("mock://"),
  "SAR create gate runs against the mock-mode CI server (see playwright.config.ts)",
);

/** Read a SAR org's status straight from the DB to prove the create transaction
 *  persisted — not just that the UI navigated. Own short-lived connection (the
 *  app's lib/db pulls in strict env we don't want in-process here). */
async function declarationByOrgName(name: string) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("declarationByOrgName: DATABASE_URL is not set");
  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    const rows = await sql<{ occasion: string; applicant_role: string; declaration_version: number }[]>`
      SELECT d.occasion, d.applicant_role, d.declaration_version
      FROM sar_application_declarations d JOIN sar_orgs o ON o.id = d.org_id
      WHERE o.name = ${name}`;
    return rows.length === 1 ? { ...rows[0] } : rows;
  } finally {
    await sql.end();
  }
}

async function orgStatusByName(name: string): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("orgStatusByName: DATABASE_URL is not set");
  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    const rows = await sql<{ status: string }[]>`
      SELECT status FROM sar_orgs WHERE name = ${name} LIMIT 1
    `;
    return rows[0]?.status ?? null;
  } finally {
    await sql.end();
  }
}

test.describe("SAR org creation (mock)", () => {
  test("?type=ski_patrol preselects a patrol and offers only the statuses that fit it", async ({ page }) => {
    await signIn(page);
    await page.goto("/sar/new?type=ski_patrol");
    const type = page.getByLabel("Type", { exact: true });
    const status = page.getByLabel("Operating status");
    await expect(type).toHaveValue("ski_patrol");
    // A resort-employed patrol picks "other" and describes itself.
    await expect(status).toHaveValue("other");
    await expect(page.getByLabel("Describe your organization type")).toBeVisible();
    await expect(status.locator('option[value="county_sar"]')).toHaveCount(0);
    await expect(page.getByText(/letter from the ski area/)).toBeVisible();
    await expect(page.getByText(/^Required\. A letter from your ski area consenting/)).toBeVisible();

    // A SAR team's county status doesn't survive a switch to patrol.
    await type.selectOption("sar_team");
    await status.selectOption("county_sar");
    await type.selectOption("ski_patrol");
    await expect(status).toHaveValue("other");

    // A volunteer SAR team may skip proof of authority.
    await type.selectOption("sar_team");
    await status.selectOption("volunteer_group");
    await expect(page.getByText(/^Optional for your organization type/)).toBeVisible();
    await expect(page.locator('input[name="authorityDoc"]')).not.toHaveAttribute("required", "");
  });

  test("submits an application, persists it pending, and lands on the pending page", async ({
    page,
  }) => {
    await signIn(page);

    // Unique per run so repeated runs against a persistent dev branch don't
    // collide on the name assertion.
    const orgName = `E2E SAR ${Date.now()}`;

    await page.goto("/sar/new");
    await page.getByLabel("Organization name").fill(orgName);
    await page.getByLabel("Contact name").fill("Jane Doe");
    await page.getByLabel("Contact email").fill("jane@sar.test");
    // operatingStatus defaults to county_sar — no detail field needed.
    // A document over the 4 MB cap is turned away in the browser with a hint,
    // and the input is cleared, so the form never sends a body Next.js would
    // refuse with the error page.
    const proofInput = page.locator('input[name="proofDoc"]');
    await proofInput.setInputFiles({
      name: "big-scan.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(5 * 1024 * 1024),
    });
    await expect(page.getByText(/4 MB or smaller/)).toBeVisible();
    await expect(proofInput).toHaveJSProperty("value", "");
    await proofInput.setInputFiles({
      name: "proof.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 e2e proof"),
    });
    // County SAR needs proof of authority too (AvServ plan 81 D3). The two
    // documents share 4 MB: one that would push the pair over is turned away.
    await expect(page.getByText(/^Required\. A resolution of your team's governing body/)).toBeVisible();
    const authorityInput = page.locator('input[name="authorityDoc"]');
    await authorityInput.setInputFiles({
      name: "too-big.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(4 * 1024 * 1024),
    });
    await expect(page.getByText(/together they must be 4 MB or smaller/)).toBeVisible();
    await expect(authorityInput).toHaveJSProperty("value", "");
    await authorityInput.setInputFiles({
      name: "resolution.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 e2e authority"),
    });
    await page.getByLabel("Your role in the organization").fill("Team leader");
    await page.locator('input[name="declaration1"]').check();

    // Submitted with no service area: the plain-words error shows, and nothing
    // else is lost, the chosen document included (a file input can't be
    // refilled, so the form must not be reset).
    await page.getByRole("button", { name: /submit application/i }).click();
    await expect(page.getByText("Draw your service area on the map, or enter its corner points.")).toBeVisible();
    await expect(page.getByText("proof.pdf")).toBeVisible();
    await expect(page.getByText("resolution.pdf")).toBeVisible();
    expect(await proofInput.evaluate((el) => (el as HTMLInputElement).files?.length ?? 0)).toBe(1);
    await expect(page.getByLabel("Organization name")).toHaveValue(orgName);
    await expect(page.getByLabel("Your role in the organization")).toHaveValue("Team leader");
    await expect(page.locator('input[name="declaration1"]')).toBeChecked();

    await enterServiceArea(page);
    await page.getByRole("button", { name: /submit application/i }).click();

    await page.waitForURL("**/sar/pending");
    // The heading, not getByText: Next's route announcer repeats the page title.
    await expect(page.getByRole("heading", { name: "Application received" })).toBeVisible();
    await expect(page.getByText(orgName)).toBeVisible();

    // The create transaction actually wrote a pending row (this is the boundary
    // the gate exists to protect — org + region + membership + audit in one tx).
    await expect
      .poll(() => orgStatusByName(orgName), {
        message: "createSarOrgAction should have inserted a pending sar_orgs row",
      })
      .toBe("pending");
    // With the applicant's role and the declaration as shown (AvServ plan 81).
    expect(await declarationByOrgName(orgName)).toEqual({ occasion: "submitted", applicant_role: "Team leader", declaration_version: 1 });
  });
});
