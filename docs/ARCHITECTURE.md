# Architecture

Receipt Ledger is a static React + TypeScript + Vite app. All logic runs in the browser; there is no backend.

```
 file / text ──► extract.ts ──► text ──► parser.ts ──► ParsedReceipt ──► draft.ts ──► ReceiptForm (user review)
   │                │                                                                         │
   │       ┌────────┼─────────┐                                                               ▼
   │    ocr.ts   pdf.ts   csvReceipt.ts                                              Transaction ──► App state
   │  (Tesseract) (PDF.js)                                                                          │
   └── image / PDF / TXT / CSV                                              storage.ts (localStorage, JSON) ◄─┤
                                                           stats.ts (totals, budgets, anomalies) ◄──────────┤
                                                           exporters.ts (CSV, HTML report) ◄────────────────┘
```

## Modules (`src/lib`)

| File | Responsibility |
| --- | --- |
| `extract.ts` | Chooses the path by file type and returns `{text, source, ocrConfidence, previewUrl, notes}`. Heavy libraries are loaded with dynamic `import()` only when needed. |
| `ocr.ts` | Lazily creates one Tesseract.js worker. Paths for the worker, core and language data are absolute URLs under `/vendor/tesseract`. Images smaller than 1000 px wide are upscaled, larger than 3200 px are downscaled before recognition. |
| `pdf.ts` | PDF.js text extraction. Text items are grouped into lines by y position, and wide x gaps become several spaces so the parser sees price columns. With fewer than 20 non-space characters the pages are rendered to canvas at scale 2.2 for OCR. |
| `csvReceipt.ts` | Small RFC-4180 CSV parser. A recognised header turns rows into receipt text lines. |
| `parser.ts` | Receipt text to fields (see below). Pure functions, no DOM. |
| `categories.ts` | Category list, colours and the keyword scorer. |
| `draft.ts` | String-typed form state, validation, conversion to `Transaction`, and the items + tax vs total reconciliation. |
| `stats.ts` | Month filter, totals by category, budget status, month summary and projection, trend, anomaly rules. |
| `storage.ts` | Defaults, sanitising/validation of stored and imported data, `localStorage` load/save, JSON serialisation. |
| `exporters.ts` | CSV (with formula-injection guard) and the standalone HTML report. |
| `sample.ts` | Deterministic demo ledger, built relative to a reference month. |

Money is stored as integer minor units (cents) everywhere and only formatted at the edge with `Intl.NumberFormat`.

## Parser heuristics

All rules are regular expressions and keyword lists in `parser.ts`.

- **Amounts.** A token needs a two-digit decimal part (`12.50`, `1,234.56`, `12,50`, `1.234,56`). Optional currency symbol (`$ € £ ₹ S$ A$ C$ US$`), a leading minus, parentheses or a trailing `CR` mean a negative. Percentages (`9%`) are blanked first, and a number glued to other digits or separators (dates, phone numbers) is not an amount. A spaced hyphen (`Latte - 4.50`) is not a minus sign. A space inside a number (`1 299.00`) means thousands only when the amount has a currency symbol (`S$1 299.00`) or sits on a subtotal, total or payment line; elsewhere the last group is the amount (`Steak 1 120.00` is 120.00). A dd.mm.yy date such as `14.03.26`, with or without a dot leader before it, is never an amount.
- **Merchant.** An explicit `Merchant:`/`Store:` line wins (confidence 0.95). Otherwise the first of the top 8 lines that has at least 3 letters, is not mostly digits, has no amount or date, and does not look like a header (`receipt`, `invoice`, `tel`, `www`, `order`, ...). Confidence 0.85 in the top three lines, 0.65 below. An all-caps name is title-cased.
- **Date.** Year-first (`2026-03-14`), numeric day/month/year, and named months (`14 Mar 2026`, `March 14, 2026`); the month word must be a real month or abbreviation. If both the first and second number are 12 or lower and different, the date is ambiguous: it is read using the "Ambiguous dates" setting (default day first), confidence drops to 0.6 and a warning is added. Years before 2000 or after next year are ignored. A date on a line with `valid`, `expiry`, `until`, `return by` or `before` loses 0.5 confidence, and a date after today loses to any date on or before today, so a voucher expiry does not replace the purchase date. A future winner gets a warning. No date means today, confidence 0, with a warning.
- **Total.** Priority 3: `grand total`, `total due`, `amount due`, `balance due`, and similar. Priority 2: a line with `total` (but not `subtotal`, `total items`, `total savings`). A line is skipped as a part of the bill when `total` is directly followed by a tax word or service charge (`Total GST 0.90`, `Total Tax`, `Total Service Charge`) or by `excl`/`before GST` (`Total Excl GST 10.00`). `Total Inc GST`, `Total with GST`, `Total (GST 9%)` and `Total Before Rounding` are read as the total. Priority 1: payment lines (`visa`, `paid`, `tendered`, `nets`, `paynow`, `grabpay` and similar wallets), which are also kept out of the line items. The highest priority wins; ties go to the later line. If the amount is on the next line it is read from there. With no candidate, the largest amount on the receipt is used at confidence 0.35 with a warning.
- **Tax and subtotal.** Lines with `tax`, `gst`, `vat`, `hst`, `pst` add to tax; `subtotal` is read for display only.
- **Line items.** A line with an amount that is not a total, tax, payment, change or similar keyword line. The last amount is the line total. `2 x Latte`, `Latte x2` and a leading small integer set the quantity (a leading number followed by a unit such as `oz` or `kg` is not a quantity). A description-only line followed by an amount-only line is joined. Discount, coupon, promo and voucher lines become negative items.
- **Reconciliation.** Items + tax is compared with the total (tolerance 0.02). If they differ, but treating the amount on quantity lines as unit prices makes them match, the amounts are converted and a warning says so. Otherwise a warning is added and total confidence is capped at 0.8. If they match, total confidence rises slightly.
- **Overall confidence.** The mean of merchant, date and total confidence, minus 0.05 when no items were found. It is a summary of these rules, not a probability of being correct.
- **Category.** Keyword hits in the merchant count 3, hits in item descriptions count 1. A keyword must start at a word boundary (`cafe` matches `cafeteria`, `bar` does not match `embark`), and keywords of three letters or fewer must also be whole words (`bar` matches `The Bar`, not `Barnes`). The highest score wins; no hit gives "Other" at 0.2. The matched keywords are shown to the user.

## Budget and anomaly rules (`stats.ts`)

- Budget status per total and per category: `ok` below 80% of budget, `warn` from 80% up to and including 100%, `over` above 100%, `none` when no budget is set. "All months" multiplies budgets by the number of months that contain receipts.
- Projection (current month only): spent so far divided by the day of the month, times the days in the month.
- **category-outlier:** at least 3 other receipts in the same category, total above 2.5 times their median and at least 10.00 above it. 5 times or more is "high".
- **budget-share:** a single receipt of at least 25% of the monthly budget; 40% or more is "high".
- **duplicate:** same merchant (case-insensitive), date and total as an earlier entry. The earliest entry is not flagged.

The anomaly baseline is the user's own history in the same category. With fewer than three other receipts there is no baseline rule, only the budget-share and duplicate rules.

## Offline and no third-party requests

- `scripts/vendor-assets.mjs` copies `worker.min.js`, the three LSTM WASM cores, `eng.traineddata.gz`, and PDF.js fonts, CMaps and WASM into `public/vendor`. The PDF.js worker is bundled by Vite.
- Tesseract.js is configured with explicit `workerPath`, `corePath` and `langPath` and `cacheMethod: "none"`, so it never falls back to its default CDN URLs.
- Production builds add a Content-Security-Policy meta tag (`default-src 'self'`, workers from `self` and `blob:`, `wasm-unsafe-eval`). The browser tests run against that build and assert that all requests go to the local origin.
- Exported reports contain no scripts and no external references; the unit tests assert this.

## State and persistence

`App.tsx` holds one `AppData` object (`version`, `settings`, `transactions`) in React state and writes it to `localStorage` key `receipt-ledger:v1` on every change. On load and on JSON import the data goes through `validateAppData`, which rejects a wrong overall shape and drops individual invalid or duplicate-id transactions (the import reports how many). If the stored data is unreadable, from another version, or has invalid receipts, `loadData` copies the raw text to `receipt-ledger:v1:corrupt`, `App.tsx` shows a notice, and nothing is written back until the user changes something. The notice has a "Download the saved copy" button that saves the raw stored text as a file. If the backup copy itself cannot be written (storage full), autosave is held until the user downloads the saved copy or chooses "Continue without a backup", so the first edit cannot destroy the only copy. A failed write (quota, private mode) shows a banner telling the user to save JSON.

## Security notes

- User text is rendered by React (escaped). The HTML report escapes every interpolated value.
- CSV cells that start with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe so spreadsheets do not run them as formulas.
- Imported JSON is treated as untrusted and sanitised field by field.
- File input is limited to 15 MB and to known types.
