import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fixture, goTab, loadSample, openApp, trackOrigins } from "./helpers";

test.describe("budget overview", () => {
  test("sample data shows budget usage, category alerts and anomalies, and the month filter changes them", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("heading", { name: "Your ledger is empty" })).toBeVisible();
    await page.getByRole("button", { name: "Load sample data" }).click();

    await expect(page.getByRole("heading", { name: "March 2026" })).toBeVisible();
    await expect(page.getByTestId("month-spent")).toHaveText("$858.82");
    await expect(page.getByTestId("budget-status")).toHaveText("Approaching limit");
    await expect(page.getByRole("meter", { name: "Monthly budget used" })).toHaveAttribute("aria-valuenow", "86");
    await expect(page.getByText(/At the current pace \(day 20 of 31\)/)).toBeVisible();

    const alerts = page.getByRole("region", { name: "Alerts & anomalies" });
    await expect(alerts.getByText(/Shopping: 168% of its \$250\.00 budget \(over\)/)).toBeVisible();
    await expect(alerts.getByText(/Dining: 82% of its/)).toBeVisible();
    await expect(alerts.getByText(/Pixel & Pine Electronics/)).toBeVisible();
    await expect(alerts.getByText(/Single purchase uses 42% of the monthly budget/)).toBeVisible();
    await expect(alerts.getByText(/Possible duplicate/)).toBeVisible();
    await expect(page.getByTestId("cat-shopping")).toContainText("$420.12");

    await page.getByLabel("Month", { exact: true }).selectOption("2026-02");
    await expect(page.getByRole("heading", { name: "February 2026" })).toBeVisible();
    await expect(page.getByTestId("month-spent")).not.toHaveText("$858.82");
    await expect(page.getByTestId("budget-status")).toHaveText("On track");
    await expect(page.getByText(/At the current pace/)).toHaveCount(0);

    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.getByRole("heading", { name: "January 2026" })).toBeVisible();
    await page.getByLabel("Month", { exact: true }).selectOption("all");
    await expect(page.getByRole("heading", { name: "All months" })).toBeVisible();
  });

  test("budget settings change the alert level and persist after reload", async ({ page }) => {
    await openApp(page);
    await loadSample(page);
    await goTab(page, "Budgets & data");
    await page.getByLabel("Total monthly budget").fill("700");
    await goTab(page, "Overview");
    await expect(page.getByTestId("budget-status")).toHaveText("Over budget");
    await expect(page.getByText(/over the monthly budget/)).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("budget-status")).toHaveText("Over budget");
  });
});

test.describe("receipt capture", () => {
  test("TXT receipt: extract, edit fields, save, edit again, and it persists across reload", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles(fixture("sample-receipt.txt"));

    await expect(page.getByRole("heading", { name: "Review before saving" })).toBeVisible();
    await expect(page.getByLabel("Merchant")).toHaveValue("Greenfield Market");
    await expect(page.getByLabel("Date")).toHaveValue("2026-03-14");
    await expect(page.getByLabel("Total")).toHaveValue("25.89");
    await expect(page.getByLabel("Tax")).toHaveValue("2.14");
    await expect(page.getByLabel("Category")).toHaveValue("groceries");
    await expect(page.getByLabel("Item 5 description")).toHaveValue("Sparkling Water");
    await expect(page.getByRole("status").filter({ hasText: "match the total" })).toBeVisible();
    await expect(page.getByText("Extraction quality")).toBeVisible();

    // user corrections before saving
    await page.getByLabel("Merchant").fill("Greenfield Market (Orchard)");
    await page.getByLabel("Category").selectOption("home");
    await page.getByLabel("Item 1 description").fill("Organic Bananas 1kg");
    await page.getByLabel("Notes").fill("Weekly shop");
    await page.getByRole("button", { name: "Save to ledger" }).click();

    await expect(page.getByText("Saved Greenfield Market (Orchard) (2026-03-14).")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Ledger · March 2026/ })).toBeVisible();
    const row = page.getByTestId("tx-row").filter({ hasText: "Greenfield Market (Orchard)" });
    await expect(row).toContainText("$25.89");
    await expect(row).toContainText("Home");
    await expect(row).toContainText("Weekly shop");

    // edit the saved receipt
    await row.getByRole("button", { name: /^Edit/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Item 1 description")).toHaveValue("Organic Bananas 1kg");
    await dialog.getByLabel("Total").fill("30.00");
    await expect(dialog.getByText(/differ from the total by \$4\.11/)).toBeVisible();
    await dialog.getByRole("button", { name: "Set total to items + tax" }).click();
    await expect(dialog.getByLabel("Total")).toHaveValue("25.89");
    await dialog.getByLabel("Total").fill("26.50");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("tx-row").filter({ hasText: "$26.50" })).toHaveCount(1);

    await page.reload();
    await goTab(page, "Ledger");
    await expect(page.getByTestId("tx-row").filter({ hasText: "Greenfield Market (Orchard)" })).toContainText("$26.50");
  });

  test("validation blocks saving until required fields are valid", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByRole("button", { name: "Enter manually" }).click();
    await page.getByRole("button", { name: "Save to ledger" }).click();
    const errors = page.getByRole("alert");
    await expect(errors).toContainText("Merchant is required");
    await expect(errors).toContainText("Total must be an amount greater than zero");

    await page.getByLabel("Merchant").fill("Corner Shop");
    await page.getByLabel("Total").fill("12.5");
    await page.getByRole("button", { name: "+ Add line item" }).click();
    await page.getByLabel("Item 1 amount").fill("abc");
    await page.getByRole("button", { name: "Save to ledger" }).click();
    await expect(page.getByRole("alert")).toContainText("Item 1 needs a description");
    await page.getByRole("button", { name: "Remove item 1" }).click();
    await page.getByRole("button", { name: "Save to ledger" }).click();
    await expect(page.getByTestId("tx-row")).toContainText("$12.50");
  });

  test("pasted text and CSV receipts go through the same parser", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByRole("button", { name: "Paste receipt text" }).click();
    await page.getByLabel("Receipt text").fill("COPPER KETTLE CAFE\n2026-03-02\n2 x Flat white 9.60\nCroissant 4.20\nTOTAL 13.80");
    await page.getByRole("button", { name: "Read this text" }).click();
    await expect(page.getByLabel("Merchant")).toHaveValue("Copper Kettle Cafe");
    await expect(page.getByLabel("Category")).toHaveValue("dining");
    await expect(page.getByLabel("Total")).toHaveValue("13.80");
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByLabel("Receipt file").setInputFiles(fixture("sample-items.csv"));
    await expect(page.getByText(/CSV columns recognised/)).toBeVisible();
    await expect(page.getByLabel("Merchant")).toHaveValue("Greenfield Market");
    await expect(page.getByLabel("Total")).toHaveValue("23.75");
    await expect(page.getByLabel("Item 2 qty")).toHaveValue("2");
  });

  test("re-parsing corrected text updates the form", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles(fixture("sample-receipt.txt"));
    const text = page.getByLabel("Extracted text");
    await text.fill("Fixed Store\n2026-03-05\nTOTAL 9.99");
    await page.getByRole("button", { name: "Re-parse text" }).click();
    await expect(page.getByLabel("Merchant")).toHaveValue("Fixed Store");
    await expect(page.getByLabel("Total")).toHaveValue("9.99");
  });

  test("rejects unsupported files with a clear message", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles({ name: "notes.docx", mimeType: "application/octet-stream", buffer: Buffer.from("hello") });
    await expect(page.getByRole("alert")).toContainText("Unsupported file type");
  });

  test("PDF with a text layer is read without OCR", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles(fixture("sample-receipt.pdf"));
    await expect(page.getByText(/Text taken from the PDF's own text layer/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("Merchant")).toHaveValue("Greenfield Market");
    await expect(page.getByLabel("Total")).toHaveValue("25.89");
    await expect(page.getByLabel("Date")).toHaveValue("2026-03-14");
    await expect(page.getByLabel("Item 2 description")).toHaveValue("Oat Milk 1L");
  });
});

test.describe("OCR (Tesseract.js running locally in the browser)", () => {
  test("image receipt: OCR extracts merchant, date, total and items; no third-party requests", async ({ page }) => {
    test.setTimeout(180_000);
    const origins = trackOrigins(page);
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles(fixture("sample-receipt.png"));

    await expect(page.getByRole("heading", { name: "Review before saving" })).toBeVisible({ timeout: 150_000 });
    await expect(page.getByAltText("Uploaded receipt")).toBeVisible();
    await expect(page.getByText(/OCR engine confidence \d+%/)).toBeVisible();
    await expect(page.getByLabel("Merchant")).toHaveValue(/greenfield market/i);
    await expect(page.getByLabel("Date")).toHaveValue("2026-03-14");
    await expect(page.getByLabel("Total")).toHaveValue("25.89");
    await expect(page.getByLabel("Item 1 description")).toHaveValue(/Bananas/i);
    await expect(page.getByLabel("Category")).toHaveValue("groceries");

    await page.getByRole("button", { name: "Save to ledger" }).click();
    await expect(page.getByTestId("tx-row").filter({ hasText: /greenfield market/i })).toContainText("$25.89");
    expect([...origins]).toEqual(["http://127.0.0.1:4183"]);
  });

  test("sample receipt button runs the same OCR pipeline", async ({ page }) => {
    test.setTimeout(180_000);
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByRole("button", { name: "Try the sample receipt image" }).click();
    await expect(page.getByLabel("Total")).toHaveValue("25.89", { timeout: 150_000 });
  });

  test("scanned PDF (no text layer) falls back to rendering plus OCR", async ({ page }) => {
    test.setTimeout(180_000);
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByLabel("Receipt file").setInputFiles(fixture("scanned-receipt.pdf"));
    await expect(page.getByText(/No text layer in this PDF/)).toBeVisible({ timeout: 150_000 });
    await expect(page.getByLabel("Total")).toHaveValue("25.89");
    await expect(page.getByLabel("Merchant")).toHaveValue(/greenfield market/i);
  });
});

test.describe("ledger, export and backup", () => {
  test("CSV and HTML report downloads contain the filtered month", async ({ page }) => {
    await openApp(page);
    await loadSample(page);
    await goTab(page, "Ledger");
    await expect(page.getByTestId("tx-row")).toHaveCount(12);

    const csvDl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    const csv = await csvDl;
    expect(csv.suggestedFilename()).toBe("receipt-ledger-2026-03.csv");
    const csvText = await readFile(await csv.path(), "utf8");
    const lines = csvText.trim().split("\r\n");
    expect(lines[0]).toBe("date,merchant,category,total,tax,currency,items,source,notes,id");
    expect(lines).toHaveLength(13);
    expect(csvText).toContain("Pixel & Pine Electronics,Shopping,420.12,31.12,USD");
    expect(csvText).not.toContain("2026-02-");

    const repDl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export report (HTML)" }).click();
    const report = await repDl;
    expect(report.suggestedFilename()).toBe("receipt-ledger-report-2026-03.html");
    const html = await readFile(await report.path(), "utf8");
    expect(html).toContain("<title>Receipt Ledger report – March 2026</title>");
    expect(html).toContain("Spend by category");
    expect(html).toContain("Pixel &amp; Pine Electronics");
    expect(html).toContain("Approaching budget");
    expect(html).not.toMatch(/<script/i);

    // the report opens standalone, offline, with no network
    const standalone = await page.context().newPage();
    await standalone.setContent(html);
    await expect(standalone.getByRole("heading", { name: "Spend by category" })).toBeVisible();
    await expect(standalone.locator("svg[aria-label='Spend by category']")).toBeVisible();
    await standalone.close();

    // all-months export
    await page.getByLabel("Month", { exact: true }).selectOption("all");
    const allDl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    expect((await allDl).suggestedFilename()).toBe("receipt-ledger-all.csv");
  });

  test("search, category filter and delete", async ({ page }) => {
    await openApp(page);
    await loadSample(page);
    await goTab(page, "Ledger");
    await page.getByLabel("Search").fill("ramen");
    await expect(page.getByTestId("tx-row")).toHaveCount(2);
    await page.getByLabel("Search").fill("");
    await page.getByLabel("Category", { exact: true }).selectOption("health");
    await expect(page.getByTestId("tx-row")).toHaveCount(1);
    await page.getByRole("button", { name: /^Delete Harbor Pharmacy/ }).click();
    await page.getByRole("button", { name: /^Confirm delete Harbor Pharmacy/ }).click();
    await expect(page.getByText("No receipts match")).toBeVisible();
  });

  test("JSON backup: save, clear everything, load it back", async ({ page }) => {
    await openApp(page);
    await loadSample(page);
    await goTab(page, "Budgets & data");
    await page.getByLabel("Total monthly budget").fill("1234.50");

    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save data as JSON" }).click();
    const file = await dl;
    expect(file.suggestedFilename()).toBe("receipt-ledger-data-2026-03-20.json");
    const path = await file.path();
    const json = JSON.parse(await readFile(path, "utf8"));
    expect(json).toMatchObject({ app: "receipt-ledger", version: 1 });
    expect(json.transactions).toHaveLength(31);
    expect(json.settings.monthlyBudget).toBe(123450);

    await page.getByRole("button", { name: "Clear all data" }).click();
    await page.getByRole("button", { name: "Yes, delete all receipts" }).click();
    await expect(page.getByText("All data cleared.")).toBeVisible();
    await expect(page.getByText("0 receipts stored")).toBeVisible();

    await page.getByLabel("Load JSON file").setInputFiles(path);
    await expect(page.getByText("Loaded 31 receipts.")).toBeVisible();
    await expect(page.getByLabel("Total monthly budget")).toHaveValue("1234.50");

    await page.getByLabel("Load JSON file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from('{"nope":true}') });
    await expect(page.getByText(/Unsupported data version|not a Receipt Ledger/)).toBeVisible();
    await goTab(page, "Ledger");
    await expect(page.getByTestId("tx-row")).toHaveCount(12);
  });
});

test.describe("stored data safety", () => {
  const KEY = "receipt-ledger:v1";
  const BACKUP = "receipt-ledger:v1:corrupt";
  const tx = (merchant: string, date = "2026-03-01") => ({ id: merchant.replace(/\W/g, "-"), merchant, date, total: 100, category: "other" });
  const cases = [
    { name: "truncated JSON", raw: '{"version":1,"transactions":[{"id":"a","merchant":"My Real Cafe"', notice: /could not be read/ },
    { name: "newer version", raw: JSON.stringify({ version: 2, settings: {}, transactions: [tx("My Real Cafe")] }), notice: /different version of the app \(version 2\)/ },
    { name: "one invalid receipt", raw: JSON.stringify({ version: 1, settings: {}, transactions: [tx("Good"), tx("Bad", "2026-13-45"), tx("Good2")] }), notice: /1 saved receipt was invalid/ },
  ];
  for (const c of cases) {
    test(`${c.name}: original is kept, a notice is shown, nothing is saved until an edit`, async ({ page }) => {
      await page.addInitScript(([key, raw]) => {
        if (!localStorage.getItem("seeded")) {
          localStorage.setItem(key, raw);
          localStorage.setItem("seeded", "1");
        }
      }, [KEY, c.raw]);
      await openApp(page);
      await expect(page.getByRole("alert").filter({ hasText: c.notice })).toBeVisible();
      expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(c.raw);
      expect(await page.evaluate((k) => localStorage.getItem(k), BACKUP)).toBe(c.raw);

      await page.reload();
      expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(c.raw);

      await goTab(page, "Budgets & data");
      await page.getByLabel("Total monthly budget").fill("500");
      await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), KEY)).not.toBe(c.raw);
      expect(await page.evaluate((k) => localStorage.getItem(k), BACKUP)).toBe(c.raw);
    });
  }

  for (const raw of ["null", "{}"]) {
    test(`R8: stored ${raw} gives plain wording`, async ({ page }) => {
      await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, raw]);
      await openApp(page);
      const alert = page.getByRole("alert").filter({ hasText: /could not be read/ });
      await expect(alert).toContainText("not in the format Receipt Ledger saves");
      await expect(alert).not.toContainText(/file|export|undefined/i);
    });
  }

  test("R3: the notice offers the saved copy as a download", async ({ page }) => {
    const raw = '{"version":1,"transactions":[{"id":"a","merchant":"My Real Cafe"';
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, raw]);
    await openApp(page);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download the saved copy" }).click();
    const file = await (await download).createReadStream();
    let text = "";
    for await (const chunk of file) text += chunk;
    expect(text).toBe(raw);
  });

  test("R4: with no backup written, autosave waits for a download or a confirmation", async ({ page }) => {
    const raw = '{"version":1,"transactions":[{"id":"a","merchant":"My Real Cafe"';
    await page.addInitScript(
      ([key, value]) => {
        localStorage.setItem(key, value);
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k: string, v: string) {
          if (k.startsWith(`${key}:corrupt`)) throw new DOMException("quota", "QuotaExceededError");
          return set.call(this, k, v);
        };
      },
      [KEY, raw],
    );
    await openApp(page);
    await expect(page.getByRole("alert").filter({ hasText: /backup copy could not be written/ })).toBeVisible();
    await goTab(page, "Budgets & data");
    await page.getByLabel("Total monthly budget").fill("500");
    await page.waitForTimeout(300);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(raw);

    await page.getByRole("button", { name: "Continue without a backup" }).click();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), KEY)).not.toBe(raw);
  });

  test("R7: the Keep them button has focus when the confirmation appears", async ({ page }) => {
    await openApp(page);
    await loadSample(page);
    await goTab(page, "Budgets & data");
    await page.getByRole("button", { name: "Clear all data" }).click();
    await expect(page.getByRole("button", { name: "Keep them" })).toBeFocused();
    await page.getByRole("button", { name: "Keep them" }).click();
    await page.getByRole("button", { name: "Load sample data" }).click();
    await expect(page.getByRole("button", { name: "Keep them" })).toBeFocused();
  });

  test("sample data and JSON import ask before replacing receipts", async ({ page }) => {
    await openApp(page);
    await goTab(page, "Scan receipt");
    await page.getByRole("button", { name: "Enter manually" }).click();
    await page.getByLabel("Merchant").fill("My Real Cafe");
    await page.getByLabel("Total").fill("4.50");
    await page.getByRole("button", { name: "Save to ledger" }).click();
    await expect(page.getByTestId("tx-row")).toContainText("My Real Cafe");

    await goTab(page, "Budgets & data");
    await page.getByRole("button", { name: "Load sample data" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /replaces the 1 stored receipt/ })).toBeVisible();
    await page.getByRole("button", { name: "Keep them" }).click();
    await expect(page.getByText("1 receipt stored")).toBeVisible();

    const json = JSON.stringify({ app: "receipt-ledger", version: 1, settings: {}, transactions: [tx("Imported Shop")] });
    await page.getByLabel("Load JSON file").setInputFiles({ name: "d.json", mimeType: "application/json", buffer: Buffer.from(json) });
    await expect(page.getByRole("alert").filter({ hasText: /replaces the 1 stored receipt/ })).toBeVisible();
        await expect(page.getByText("Loaded 1 receipts.")).toHaveCount(0);
    await page.getByRole("button", { name: "Yes, replace my receipts" }).click();
    await expect(page.getByText("Loaded 1 receipts.")).toBeVisible();

    await page.getByRole("button", { name: "Load sample data" }).click();
    await page.getByRole("button", { name: "Yes, replace my receipts" }).click();
    await expect(page.getByText(/Sample data loaded/)).toBeVisible();
  });
});
