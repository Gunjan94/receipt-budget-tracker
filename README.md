# Receipt Ledger

A local-first receipt scanner and monthly budget tracker. Add a receipt (photo, PDF, text or CSV), check the extracted merchant, date, total and line items, file it under a category, and watch the month's budget, category totals and anomalies update. Everything runs in the browser. No server, no accounts, no network calls at runtime.

![Overview](docs/images/overview.png)

## What works

| Area | Behaviour |
| --- | --- |
| Image receipts (JPG, PNG, WebP) | OCR with [Tesseract.js](https://github.com/naptha/tesseract.js) (English). The worker, WASM core and language data are copied into `public/vendor/tesseract` at build time (generated and git-ignored, not committed). |
| PDF receipts | Text layer read with [PDF.js](https://mozilla.github.io/pdf.js/). A PDF with no text layer is rendered page by page (first 3 pages) and sent through the same OCR. |
| TXT and CSV | Parsed directly. A CSV with `description`/`item` and `amount`/`price` columns (plus optional `qty`, `merchant`, `date`) becomes line items. Any other CSV is read as plain text. |
| Pasted text, manual entry | Same parser and review form. |
| Extraction | Merchant, date, total, tax, subtotal and line items from regex and keyword rules. Each field shows a confidence badge and a one-line reason. Warnings are listed (ambiguous date, no total line, items do not add up to the total, low OCR confidence). |
| Review | Every field is editable before saving, including line items. The extracted text can be corrected and re-parsed. Saved receipts can be edited later. |
| Categories | Ten fixed categories. A keyword score suggests one and says which keyword matched. You choose the final value. |
| Budgets | Monthly total budget and optional per-category budgets. Meter, 80% warning and over-budget alerts, plus a straight-line month-end projection for the current month. |
| Anomalies | Large purchase against the category's median, single purchase as a share of the monthly budget, and possible duplicates. Rules are listed in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). |
| Views | Overview (donut, category meters, alerts, six-month trend), Ledger (search, category filter, edit, delete), month filter including "All months". |
| Export | CSV of the filtered month, a standalone HTML report (inline CSS and SVG, no scripts), and JSON save/load of all data. |
| Persistence | `localStorage`. If stored data is unreadable, from a newer version, or has invalid receipts, the app keeps the original text under `receipt-ledger:v1:corrupt`, shows a notice, and does not overwrite the stored data until you change something. |

![Review a scanned receipt](docs/images/scan-review.png)

More screenshots: [ledger](docs/images/ledger.png), [edit dialog](docs/images/edit-receipt.png), [budgets and data](docs/images/budgets-data.png), [exported report](docs/images/report.png), [mobile layout](docs/images/mobile-overview.png).

## What it is not

There is no AI model, no cloud OCR and no learning from your corrections. OCR is Tesseract's LSTM engine; field extraction is hand-written rules. It works best on a flat, well-lit, single-column receipt in English, and it will get some receipts wrong, which is why every receipt goes through a review step. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for the specifics.

## Run it

Developed and tested on Node 24 (Vite 8 needs Node 20.19 or newer).

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

`npm run dev`, `build` and the browser tests first run `npm run vendor`, which copies the OCR and PDF assets out of `node_modules` into `public/vendor` (about 19 MB, git-ignored). The built app in `dist/` is self-contained and can be served by any static file server.

The try-it path with no files: Budgets & data, then "Load sample data", or Scan receipt, then "Try the sample receipt image" to run the bundled receipt image through OCR.

## Checks

```bash
npm run lint         # eslint + tsc --noEmit
npm test             # vitest unit tests (112 tests)
npm run test:e2e     # builds, serves the production build, runs Playwright (23 tests)
npm run screenshots  # regenerates docs/images
```

First time only: `npx playwright install chromium`.

Unit tests cover the parser (amounts, dates, totals, items, merchant, categories, CSV), a table of 14 realistic Singapore receipts that pins merchant, date and total (`tests/corpus.test.ts`), budget and category totals, month filtering, anomaly rules, draft validation, localStorage and JSON import/export validation, CSV escaping and the HTML report (including escaping and no scripts).

Browser tests run against the production build, which ships a same-origin Content-Security-Policy. They cover the overview and month filter, budget changes, receipt capture from TXT, CSV, pasted text and PDF, editing and saving, validation, real in-browser OCR of the fixture PNG and of a scanned PDF (asserting that every request goes to the local origin), CSV and HTML report downloads, search and delete, and a JSON backup/restore round trip. "Today" is frozen to 2026-03-20 so the results are deterministic.

### Fixtures

`e2e/fixtures` holds a rendered receipt image, the same receipt as TXT, a CSV, a text-layer PDF and an image-only PDF. They are committed. `python3 scripts/make_fixtures.py` regenerates them (needs Pillow and a monospace font; macOS Menlo or DejaVu Sans Mono).

## Project layout

```
src/lib/        parser, categories, stats, storage, exporters, OCR and PDF wrappers
src/components/ React views (Overview, ScanView, LedgerView, SettingsView, ReceiptForm)
tests/          vitest unit tests
e2e/            Playwright specs and fixtures
scripts/        vendor-assets.mjs, make_fixtures.py
docs/           ARCHITECTURE.md, LIMITATIONS.md, images/
```

## Third-party components

React, Tesseract.js and tesseract.js-core, the `@tesseract.js-data/eng` language data, and PDF.js (all Apache-2.0 or MIT licensed) are bundled into the build or vendored into `public/vendor`. Receipt Ledger itself is MIT licensed, see [LICENSE](LICENSE).
