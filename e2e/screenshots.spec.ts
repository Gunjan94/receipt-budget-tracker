import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fixture, goTab, loadSample, openApp } from "./helpers";

// Regenerates docs/images/*.png. Run with: npm run screenshots
const OUT = resolve(process.cwd(), "docs/images");

test.describe.configure({ mode: "serial" });

test("capture README screenshots", async ({ page }) => {
  test.setTimeout(240_000);
  await openApp(page);
  await loadSample(page);

  await page.getByRole("button", { name: "Dismiss message" }).click();
  await page.screenshot({ path: `${OUT}/overview.png`, fullPage: true });

  await goTab(page, "Scan receipt");
  await page.screenshot({ path: `${OUT}/scan-empty.png` });
  await page.getByLabel("Receipt file").setInputFiles(fixture("sample-receipt.png"));
  await expect(page.getByRole("heading", { name: "Review before saving" })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByLabel("Total")).toHaveValue("25.89");
  await page.screenshot({ path: `${OUT}/scan-review.png`, fullPage: true });
  await page.getByRole("button", { name: "Save to ledger" }).click();

  await expect(page.getByRole("heading", { name: /Ledger · March 2026/ })).toBeVisible();
  await page.screenshot({ path: `${OUT}/ledger.png`, fullPage: true });

  await page.getByTestId("tx-row").first().getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: `${OUT}/edit-receipt.png` });
  await page.getByRole("button", { name: "Close dialog" }).click();

  await goTab(page, "Budgets & data");
  await page.screenshot({ path: `${OUT}/budgets-data.png`, fullPage: true });

  // exported report rendered standalone
  await goTab(page, "Ledger");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export report (HTML)" }).click();
  const html = await readFile(await (await dl).path(), "utf8");
  const rep = await page.context().newPage();
  await rep.setViewportSize({ width: 1000, height: 900 });
  await rep.setContent(html);
  await rep.screenshot({ path: `${OUT}/report.png`, fullPage: true });

  const mobile = await page.context().newPage();
  await mobile.clock.setFixedTime(new Date("2026-03-20T10:00:00"));
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto("/");
  await mobile.screenshot({ path: `${OUT}/mobile-overview.png`, fullPage: true });
});
