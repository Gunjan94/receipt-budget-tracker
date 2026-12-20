import { expect, type Page } from "@playwright/test";
import { resolve } from "node:path";

export const FIXTURES = resolve(process.cwd(), "e2e/fixtures");
export const fixture = (name: string) => resolve(FIXTURES, name);

/** Freeze "today" so month filters, projections and sample data are deterministic. */
export async function openApp(page: Page, now = "2026-03-20T10:00:00") {
  await page.clock.setFixedTime(new Date(now));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Receipt Ledger" })).toBeVisible();
}

export async function goTab(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}

export async function loadSample(page: Page) {
  await goTab(page, "Budgets & data");
  await page.getByRole("button", { name: "Load sample data" }).click();
  await expect(page.getByText(/Sample data loaded/)).toBeVisible();
  await goTab(page, "Overview");
}

/** Records every request origin so tests can assert that nothing leaves 127.0.0.1. */
export function trackOrigins(page: Page): Set<string> {
  const origins = new Set<string>();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "http:" || u.protocol === "https:") origins.add(u.origin);
  });
  return origins;
}
