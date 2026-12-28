import { parseAmount, toDecimal } from "./money";

/** Minimal RFC-4180 style CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const DESC_COLS = ["description", "item", "name", "product", "details"];
const AMOUNT_COLS = ["amount", "price", "line_total", "line total", "cost", "total"];
const QTY_COLS = ["qty", "quantity"];
const MERCHANT_COLS = ["merchant", "store", "vendor"];
const DATE_COLS = ["date"];

function colIndex(header: string[], names: string[]): number {
  for (const n of names) {
    const i = header.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * CSV receipts become receipt text so they go through the same parser as OCR output.
 * With a recognised header (description/item + amount/price columns) each row becomes a line item.
 * Otherwise the cells of each row are simply joined with wide gaps.
 */
export function csvToReceiptText(csv: string): { text: string; structured: boolean } {
  const rows = parseCsv(csv);
  if (rows.length === 0) return { text: "", structured: false };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const di = colIndex(header, DESC_COLS);
  const ai = colIndex(header, AMOUNT_COLS);
  if (di < 0 || ai < 0 || di === ai) {
    return { text: rows.map((r) => r.map((c) => c.trim()).join("  ")).join("\n"), structured: false };
  }
  const qi = colIndex(header, QTY_COLS);
  const mi = colIndex(header, MERCHANT_COLS);
  const dti = colIndex(header, DATE_COLS);
  // With a qty column, a "price" column is the price of one unit; amount / line_total / total / cost columns are line totals.
  const unitPrice = qi >= 0 && header[ai] === "price";
  const body = rows.slice(1);
  const lines: string[] = [];
  const first = body[0] ?? [];
  if (mi >= 0 && first[mi]?.trim()) lines.push(first[mi].trim());
  if (dti >= 0 && first[dti]?.trim()) lines.push(`Date: ${first[dti].trim()}`);
  let running = 0;
  let hasTotalRow = false;
  for (const r of body) {
    const desc = (r[di] ?? "").trim();
    const parsed = parseAmount(r[ai] ?? "", false);
    if (!desc || parsed === null) continue;
    const qty = qi >= 0 ? Number(r[qi]) : 1;
    const multiple = Number.isFinite(qty) && qty > 1;
    const cents = unitPrice && multiple ? Math.round(parsed * qty) : parsed;
    if (/^total$/i.test(desc)) hasTotalRow = true;
    else if (!/^(sub\s*-?\s*total|tax|gst|vat)/i.test(desc)) running += cents;
    lines.push(`${multiple ? `${qty} x ` : ""}${desc}    ${toDecimal(cents)}`);
  }
  if (!hasTotalRow) lines.push(`TOTAL    ${toDecimal(running)}`);
  return { text: lines.join("\n"), structured: true };
}
