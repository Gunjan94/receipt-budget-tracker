# Limitations

These are the known limits as of this version. Nothing here is hidden behind a "coming soon".

## OCR

- **English only.** Only `eng.traineddata` (Tesseract "best" integer model) is vendored. Other languages and scripts need the matching language file added to `scripts/vendor-assets.mjs`.
- **Quality depends on the photo.** Tesseract reads clean, flat, high-contrast text well (the bundled fixture is read correctly). Crumpled thermal paper, shadows, skew, perspective, curved receipts and faded print produce misread characters. There is no deskew, de-warp or contrast enhancement beyond resizing.
- **No automatic correction of OCR errors.** A `0`/`O`, `1`/`l` or `5`/`S` mix-up in an amount is not repaired. A misread digit in a price is the most likely way for a wrong number to get through, so check totals against the paper receipt. The "items + tax vs total" check catches some of these but not all.
- **Single receipt per image.** Multiple receipts in one photo, or a photo with a lot of background, are not segmented.
- **Speed.** The first OCR call loads about 4 MB of WASM and 3 MB of language data from the local server. A typical receipt then takes a few seconds on a laptop, longer on phones. Large photos are downscaled to at most 3200 px on the longest side.
- **Bundle size.** The vendored OCR and PDF assets add about 19 MB to the build output (`public/vendor`). They are only fetched when you scan a file of that type.

## PDFs

- Text-layer PDFs are read from their text positions. Unusual layouts (multi-column, rotated pages, text drawn as vector outlines) can come out in the wrong order.
- Only the first 3 pages are read.
- A PDF without a text layer is rendered and OCR'd, with the same limits as images. Password-protected PDFs are not supported.

## Parsing

- **Space-separated thousands** (`1 299.00`) are read as one amount only with a currency symbol (`S$1 299.00`) or on a total, subtotal or payment line. On an item line without a symbol, the last group wins, so `TV 1 299.00` is read as 299.00. Receipts that print thousands with a space and no symbol on item lines need a manual fix; check the items against the total.
- **Refunds.** Receipts with a negative or zero total are not supported; the total field rejects them.
- **Amounts need two decimals.** `Total 45` is not recognised as money; `45.00` is. Currencies without minor units (for example JPY, KRW) are not supported.
- **One currency per ledger.** The currency setting only changes display. Receipt symbols are not read, and there is no conversion.
- **Ambiguous dates** such as `03/04/2026` follow the day-first or month-first setting. The parser warns but cannot know which is right.
- **Receipt styles.** The rules assume the usual layout: name at the top, items with the price at the end of the line, then subtotal, tax, total. Receipts where prices sit on a separate line from the description (beyond the simple wrapped-line case), tip lines, service charges, split payments, foreign-language labels (`Gesamt`, `Total TTC`) and handwritten receipts are not handled well. Service charge and tip lines are excluded from items, so items + tax may not equal the total; a warning appears.
- **Quantity detection** is heuristic (`2 x`, `x2`, small leading integer). Weighted items (`0.452 kg @ 3.20`) are read as a single line with the last amount.
- **CSV receipts.** When a CSV has a `qty` column, a `price` column is read as the price of one unit and multiplied by `qty`. Columns named `amount`, `line_total`, `total` or `cost` are read as line totals.
- **Category guess** is a keyword list. A merchant name with no keyword (for example a surname-based shop) falls back to "Other". The categories are fixed; there is no custom category editor.

## Budgets and anomalies

- Budgets are monthly and flat. There is no rollover, yearly or per-merchant budget, and no recurring transactions.
- The category-outlier rule needs at least three other receipts in that category. A new user will mostly see budget-share and duplicate flags until history builds up.
- The duplicate rule needs identical merchant, date and total. A re-scan with a slightly different merchant spelling is not caught.
- The projection is a straight line (spent so far divided by day of month). One large early purchase inflates it.
- Anomalies are prompts to look, not findings. The thresholds (2.5x, 5x, 25%, 40%, 80%) are constants in `src/lib/stats.ts`.

## Data and storage

- Data lives in the browser's `localStorage` (usually about 5 MB per origin). Receipt images are **not** stored, only the extracted fields, so a saved receipt cannot be re-opened as an image later.
- Clearing site data, using private browsing, or switching browsers loses the ledger unless you saved a JSON backup. There is no sync between devices.
- Loading sample data or a JSON file replaces the stored receipts; it does not merge. If receipts are stored, the app asks first.
- If the stored data cannot be read, the original text is copied to `receipt-ledger:v1:corrupt` (or `:2`, `:3`, ... if that key is taken), and the notice has a "Download the saved copy" button. The app never deletes these copies, not even with Clear all data, and the number of copies is not capped. Remove them in your browser's storage tools if you no longer need them.
- If that backup copy cannot be written (storage is full), the app does not save any change until you download the saved copy or choose "Continue without a backup".
- There is no encryption. Anyone with access to the browser profile can read the data.

## Export

- CSV has one row per receipt with line items joined into one cell. It does not include one row per item.
- The CSV export cannot be loaded back. Scanning it reads it as plain text. Use "Save data as JSON" to back up and restore.
- The HTML report is a static snapshot of the selected month (or all months) and is not updated afterwards.

## Testing

- Browser tests run in Chromium only. Other browsers are untested.
- OCR is tested on one generated receipt image and one image-only PDF, both clean and monospaced. They show that the pipeline works end to end, not how accurate it is on real-world photos. No accuracy figure is claimed.
- Real-world variety (crumpled paper, other languages, phone photos) has not been benchmarked.
