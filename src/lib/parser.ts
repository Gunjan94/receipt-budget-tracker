import type { CategoryId, DateOrder } from "../types";
import { guessCategory } from "./categories";
import { parseAmount, sum } from "./money";
import { todayIso } from "./ids";

/**
 * Receipt text -> structured fields. Everything here is plain regex/keyword heuristics.
 * Each field carries a confidence (0..1) and a human-readable "how" so the UI can explain it.
 */

export interface Field<T> {
  value: T;
  confidence: number;
  how: string;
}

export interface ParsedItem {
  description: string;
  qty: number;
  /** Line total in cents (negative for discounts). */
  amount: number;
}

export interface ParsedReceipt {
  merchant: Field<string>;
  date: Field<string>;
  total: Field<number | null>;
  subtotal: number | null;
  tax: number;
  items: ParsedItem[];
  category: { id: CategoryId; confidence: number; reason: string };
  warnings: string[];
  /** 0..1 summary: mean of merchant/date/total confidence, reduced when warnings are serious. */
  confidence: number;
}

export interface ParseOptions {
  dateOrder?: DateOrder;
  /** YYYY-MM-DD used as the fallback date and for plausibility checks. */
  today?: string;
}

const CUR = String.raw`(?:S\$|A\$|C\$|US\$|[$€£₹])`;
// An amount needs two decimals. Not preceded by a digit/separator (a run of 2+ dots is a leader, so it is allowed),
// not followed by another digit or separator+digit, so dates like 12.05.2024 and phone-like strings are not read as money.
// "1 299.00" (space as thousands separator) matches as one amount here; findAmounts keeps the space only when it is
// safe (currency symbol, or a total/payment line), otherwise "Steak 1 120.00" would read as 1,120.00.
const AMOUNT_RE = new RegExp(
  String.raw`(?<![\d,/])(?<!(?<!\.)\.)([-−–]?(?:${CUR}\s?)?[-−–]?(?:\d{1,3}(?: \d{3})+|\d[\d,.]*)[.,]\d{2})(?![\d]|[.,]\d)(\s?CR\b)?`,
  "gi",
);

const CUR_RE = new RegExp(CUR);
const SUBTOTAL_RE = /sub\s*-?\s*total/i;
const TAX_RE = /\b(sales\s+tax|tax|gst|vat|hst|pst|svc\s+tax)\b/i;
const TOTAL_STRONG_RE = /\b(grand\s+total|total\s+due|amount\s+due|balance\s+due|total\s+amount|amount\s+payable|total\s+payable|net\s+total|total\s+to\s+pay)\b/i;
const TOTAL_RE = /\btotal\b/i;
// "Total GST 0.90" and "Total Excl GST 10.00" are parts of the bill, not the amount to pay.
// "Total Inc GST", "Total with GST", "TOTAL (GST 9%)" and "Total Before Rounding" are the amount to pay.
const TOTAL_PART_RE = /\btotal\s+(?:(?:sales\s+)?(?:gst|tax|vat|hst|pst|svc|service\s+charge)\b|\(?\s*(?:excl\w*|exc\b|ex\b|before\s+(?:gst|tax|vat|svc|service)))/i;
const TOTAL_NOT_RE = /\b(total\s+(items?|qty|quantity|savings?|discount|points)|items?\s+total|qty\s+total)\b/i;
const WALLETS = String.raw`nets|pay\s*now|grab\s*pay|apple\s*pay|google\s*pay|pay\s*lah|ez-?\s*link|fave`;
const PAID_RE = new RegExp(String.raw`\b(amount\s+paid|paid|tendered|visa|master\s*card|amex|debit|credit\s+card|card\s+payment|payment|${WALLETS})\b`, "i");
const DISCOUNT_RE = /\b(discount|coupon|promo|voucher|markdown|member\s+saving)s?\b/i;
const EXCLUDE_LINE_RE = new RegExp(
  String.raw`\b(sub\s*-?\s*total|total|tax|gst|vat|hst|pst|change|cash|visa|master\s*card|amex|debit|credit|card|${WALLETS}|tender(?:ed)?|balance|payment|paid|rounding|tip|gratuity|service\s+charge|svc|amount\s+due|savings|points|rewards?|approval|auth(?:orization)?|ref(?:erence)?|invoice|receipt|terminal|cashier|server|table|order\s*#?|tel|phone|fax)\b`,
  "i",
);
const MERCHANT_SKIP_RE =
  /\b(receipt|invoice|tax\s+invoice|welcome|thank|tel|phone|fax|www\.|http|gst\s*(reg|no)|reg(istration)?\s*no|order|table|server|cashier|address|date|time|customer\s+copy|duplicate|cash\s*sale)\b|@|^#/i;
const UNIT_RE = /^(oz|g|kg|ml|l|lb|lbs|pcs?|pk|ct|inch|in|cm|mm)\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Month number for a full month name or a real abbreviation ("sept" included); 0 for anything else, e.g. "Marinara". */
function monthNumber(word: string): number {
  const w = word.toLowerCase();
  const i = w === "sept" ? 8 : MONTH_NAMES.includes(w) ? MONTH_NAMES.indexOf(w) : MONTHS.indexOf(w);
  return i + 1;
}

// Receipts that mention a later date (expiry, return window) are not the purchase date.
const NOT_PURCHASE_DATE_RE = /\b(valid|expir\w*|until|return\s+by|before)\b/i;

interface AmountHit {
  cents: number;
  index: number;
  raw: string;
}

function stripPercents(line: string): string {
  return line.replace(/\d+(?:[.,]\d+)?\s?%/g, (m) => " ".repeat(m.length));
}

export function findAmounts(line: string): AmountHit[] {
  const out: AmountHit[] = [];
  const clean = stripPercents(line);
  const summaryLine = SUBTOTAL_RE.test(line) || TOTAL_RE.test(line) || PAID_RE.test(line);
  for (const m of clean.matchAll(AMOUNT_RE)) {
    let full = m[0];
    let index = m.index ?? 0;
    let num = m[1];
    // "Steak 1 120.00": a space group is thousands only with a currency symbol or on a total/payment line.
    const lastSpace = num.lastIndexOf(" ");
    if (lastSpace > 0 && !CUR_RE.test(num) && !summaryLine) {
      const sign = /^[-−–]/.test(num) ? num[0] : "";
      full = full.slice(lastSpace + 1);
      index += lastSpace + 1;
      num = sign + num.slice(lastSpace + 1);
    }
    // A date such as 14.03.26 (after a dot leader, or "Ref 12.05.24") is not money.
    if (/^[-−–]?\d{1,2}\.\d{2}\.\d{2}$/.test(num) && Number(num.split(".")[1]) <= 12) continue;
    const raw = (num + (m[2] ?? "")).trim();
    let cents = parseAmount(raw, true);
    if (cents === null) continue;
    if (/CR$/i.test(raw)) cents = -Math.abs(cents);
    out.push({ cents, index, raw: full });
  }
  return out;
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

interface DateHit {
  value: string;
  confidence: number;
  line: number;
  how: string;
  ambiguous: boolean;
}

function findDateHits(lines: string[], dateOrder: DateOrder): DateHit[] {
  const hits: DateHit[] = [];
  lines.forEach((line, idx) => {
    const kw = (/\b(date|dated|issued|time)\b/i.test(line) ? 0.03 : 0) - (NOT_PURCHASE_DATE_RE.test(line) ? 0.5 : 0);
    for (const m of line.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) {
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (isValidYmd(y, mo, d))
        hits.push({ value: ymd(y, mo, d), confidence: 0.95 + kw, line: idx, how: `Year-first date "${m[0]}"`, ambiguous: false });
    }
    for (const m of line.matchAll(/(?<![\d.])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const y = fullYear(Number(m[3]));
      const shortYear = m[3].length === 2 ? 0.1 : 0;
      let day: number;
      let month: number;
      let ambiguous = false;
      if (a > 12) {
        day = a;
        month = b;
      } else if (b > 12) {
        day = b;
        month = a;
      } else {
        ambiguous = a !== b;
        [day, month] = dateOrder === "DMY" ? [a, b] : [b, a];
      }
      if (isValidYmd(y, month, day))
        hits.push({
          value: ymd(y, month, day),
          confidence: (ambiguous ? 0.6 : 0.9) + kw - shortYear,
          line: idx,
          how: ambiguous ? `Ambiguous "${m[0]}" read as ${dateOrder}` : `Numeric date "${m[0]}"`,
          ambiguous,
        });
    }
    for (const m of line.matchAll(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4}|\d{2})(?!\d|[.,]\d)/g)) {
      const mo = monthNumber(m[2]);
      if (mo > 0 && isValidYmd(fullYear(Number(m[3])), mo, Number(m[1])))
        hits.push({ value: ymd(fullYear(Number(m[3])), mo, Number(m[1])), confidence: 0.95 + kw, line: idx, how: `Named-month date "${m[0]}"`, ambiguous: false });
    }
    for (const m of line.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d|[.,]\d)/g)) {
      const mo = monthNumber(m[1]);
      if (mo > 0 && isValidYmd(Number(m[3]), mo, Number(m[2])))
        hits.push({ value: ymd(Number(m[3]), mo, Number(m[2])), confidence: 0.95 + kw, line: idx, how: `Named-month date "${m[0]}"`, ambiguous: false });
    }
  });
  return hits;
}

function titleCaseIfShouting(s: string): string {
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3 || letters !== letters.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s'&-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}

function cleanMerchant(s: string): string {
  return s.replace(/^[\s*=#_~\-.|]+|[\s*=#_~\-.|]+$/g, "").replace(/\s{2,}/g, " ").trim();
}

function findMerchant(lines: string[]): { field: Field<string>; line: number } {
  for (const [idx, line] of lines.slice(0, 12).entries()) {
    const kv = line.match(/^\s*(merchant|store|vendor|shop|retailer)\s*[:=-]\s*(.+)$/i);
    if (kv)
      return { field: { value: titleCaseIfShouting(cleanMerchant(kv[2])), confidence: 0.95, how: `Explicit "${kv[1]}:" line` }, line: idx };
  }
  const candidates = lines.slice(0, 8);
  for (let i = 0; i < candidates.length; i++) {
    const line = cleanMerchant(candidates[i]);
    const letters = (line.match(/[A-Za-z]/g) ?? []).length;
    if (letters < 3) continue;
    if ((line.match(/\d/g) ?? []).length > letters) continue;
    if (MERCHANT_SKIP_RE.test(line)) continue;
    if (findAmounts(line).length > 0) continue;
    if (findDateHits([line], "DMY").length > 0) continue;
    return {
      field: {
        value: titleCaseIfShouting(line),
        confidence: i < 3 ? 0.85 : 0.65,
        how: `First name-like line near the top (line ${i + 1})`,
      },
      line: i,
    };
  }
  return { field: { value: "", confidence: 0, how: "No name-like line found near the top" }, line: -1 };
}

interface TotalHit {
  cents: number;
  priority: number;
  line: number;
  how: string;
}

function findTotal(lines: string[]): { hit: TotalHit | null; fallback: TotalHit | null } {
  const hits: TotalHit[] = [];
  lines.forEach((line, idx) => {
    if (SUBTOTAL_RE.test(line) || TOTAL_NOT_RE.test(line)) return;
    let priority = 0;
    if (TOTAL_STRONG_RE.test(line)) priority = 3;
    else if (TOTAL_RE.test(line)) {
      if (TOTAL_PART_RE.test(line)) return;
      priority = 2;
    } else if (PAID_RE.test(line) && !/change/i.test(line)) priority = 1;
    if (!priority) return;
    let amounts = findAmounts(line);
    if (amounts.length === 0 && priority >= 2) {
      const next = lines[idx + 1];
      if (next !== undefined) {
        const rest = findAmounts(next);
        if (rest.length === 1 && next.replace(rest[0].raw, "").replace(/[^A-Za-z]/g, "").length <= 3) amounts = rest;
      }
    }
    if (amounts.length === 0) return;
    const cents = amounts[amounts.length - 1].cents;
    if (cents <= 0) return;
    hits.push({
      cents,
      priority,
      line: idx,
      how: priority === 3 ? `"${line.trim().slice(0, 40)}" line` : priority === 2 ? `"Total" line` : `Payment line "${line.trim().slice(0, 30)}"`,
    });
  });
  let best: TotalHit | null = null;
  for (const h of hits) {
    if (!best || h.priority > best.priority || (h.priority === best.priority && h.line >= best.line)) best = h;
  }

  let fallback: TotalHit | null = null;
  lines.forEach((line, idx) => {
    if (/\b(change|cash|tender|tip|points|savings)\b/i.test(line)) return;
    for (const a of findAmounts(line)) {
      if (a.cents > 0 && (!fallback || a.cents > fallback.cents))
        fallback = { cents: a.cents, priority: 0, line: idx, how: "Largest amount on the receipt (no total line found)" };
    }
  });
  return { hit: best, fallback };
}

function parseQty(descRaw: string, singleAmount: boolean): { qty: number; description: string } {
  let desc = descRaw.trim();
  let m = desc.match(/^(\d{1,2})\s*[xX×]\s*(.+)$/);
  if (m) return { qty: Number(m[1]), description: m[2].trim() };
  m = desc.match(/^(.+?)\s+[xX×]\s*(\d{1,2})$/);
  if (m) return { qty: Number(m[2]), description: m[1].trim() };
  m = desc.match(/^(\d{1,2})\s+([A-Za-z].*)$/);
  if (m && singleAmount && Number(m[1]) > 0 && Number(m[1]) <= 20 && !UNIT_RE.test(m[2])) {
    return { qty: Number(m[1]), description: m[2].trim() };
  }
  desc = desc.replace(/\s+[xX×@]$/, "");
  return { qty: 1, description: desc };
}

function describeLine(line: string, amounts: AmountHit[]): string {
  let text = stripPercents(line);
  for (const a of amounts) text = text.replace(a.raw, " ");
  return text
    .replace(/\.{2,}/g, " ")
    .replace(/[@*]+\s*$/g, "")
    .replace(/^[\s*#\-.:|]+|[\s*#\-.:|@]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function parseReceiptText(text: string, options: ParseOptions = {}): ParsedReceipt {
  const dateOrder = options.dateOrder ?? "DMY";
  const today = options.today ?? todayIso();
  const warnings: string[] = [];
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\t/g, "  ").replace(/\s+$/g, ""))
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return {
      merchant: { value: "", confidence: 0, how: "Empty text" },
      date: { value: today, confidence: 0, how: "No text; defaulted to today" },
      total: { value: null, confidence: 0, how: "Empty text" },
      subtotal: null,
      tax: 0,
      items: [],
      category: { id: "other", confidence: 0.2, reason: "No text" },
      warnings: ["No text was found in this file."],
      confidence: 0,
    };
  }

  // Merchant
  const merchantHit = findMerchant(lines);
  const merchant = merchantHit.field;
  if (!merchant.value) warnings.push("Merchant not found. Type it in before saving.");

  // Date
  const todayYear = Number(today.slice(0, 4));
  const rawHits = findDateHits(lines, dateOrder);
  const plausible = rawHits.filter((h) => {
    const y = Number(h.value.slice(0, 4));
    return y >= 2000 && y <= todayYear + 1;
  });
  if (rawHits.length > plausible.length) warnings.push("Ignored a date with an implausible year.");
  let date: Field<string>;
  if (plausible.length) {
    // Dates after today lose to any date on or before it.
    const best = [...plausible].sort((a, b) => Number(a.value > today) - Number(b.value > today) || b.confidence - a.confidence || a.line - b.line)[0];
    date = { value: best.value, confidence: Math.min(0.99, best.confidence), how: best.how };
    if (best.ambiguous) warnings.push(`Date "${best.value}" is ambiguous (day/month order). Check it, or change the date order in Budgets & data.`);
    if (best.value > today) warnings.push("Receipt date is in the future. Check the date.");
  } else {
    date = { value: today, confidence: 0, how: "No date found; defaulted to today" };
    warnings.push("No date found; defaulted to today.");
  }

  // Total / subtotal / tax
  const { hit, fallback } = findTotal(lines);
  let total: Field<number | null>;
  if (hit) {
    const conf = hit.priority === 3 ? 0.95 : hit.priority === 2 ? 0.9 : 0.6;
    total = { value: hit.cents, confidence: conf, how: hit.how };
    if (hit.priority === 1) warnings.push("Total taken from a payment line, not a total line. Check it.");
  } else if (fallback) {
    total = { value: fallback.cents, confidence: 0.35, how: fallback.how };
    warnings.push("No total line found; using the largest amount. Check it.");
  } else {
    total = { value: null, confidence: 0, how: "No amounts found" };
    warnings.push("No total found. Type it in before saving.");
  }

  let subtotal: number | null = null;
  let tax = 0;
  lines.forEach((line, idx) => {
    if (SUBTOTAL_RE.test(line)) {
      const a = findAmounts(line);
      if (a.length) subtotal = a[a.length - 1].cents;
      else {
        const n = lines[idx + 1] ? findAmounts(lines[idx + 1]) : [];
        if (n.length === 1) subtotal = n[0].cents;
      }
      return;
    }
    if (TAX_RE.test(line) && !TOTAL_RE.test(line) && !/tax\s+invoice/i.test(line)) {
      const a = findAmounts(line);
      if (a.length) tax += a[a.length - 1].cents;
    }
  });

  // Line items
  const items: ParsedItem[] = [];
  let pendingDesc = "";
  lines.forEach((line, idx) => {
    if (idx === merchantHit.line) return;
    if (/^\s*date\b/i.test(line)) {
      pendingDesc = "";
      return;
    }
    const amounts = findAmounts(line);
    const isDiscount = DISCOUNT_RE.test(line);
    if (amounts.length === 0) {
      const t = line.trim();
      pendingDesc = /[A-Za-z]{3,}/.test(t) && !EXCLUDE_LINE_RE.test(t) && !findDateHits([t], "DMY").length && t.length < 40 ? t : "";
      return;
    }
    if (!isDiscount && EXCLUDE_LINE_RE.test(line)) {
      pendingDesc = "";
      return;
    }
    const last = amounts[amounts.length - 1];
    let amount = last.cents;
    if (isDiscount && amount > 0) amount = -amount;
    let { qty, description } = parseQty(describeLine(line, amounts), amounts.length === 1);
    if ((description.match(/[A-Za-z]/g) ?? []).length < 2 && pendingDesc) description = pendingDesc;
    pendingDesc = "";
    if ((description.match(/[A-Za-z]/g) ?? []).length < 2) return;
    if (findDateHits([description], "DMY").length) return;
    if (qty < 1) qty = 1;
    items.push({ description, qty, amount });
  });

  // Reconcile
  const itemsSum = sum(items.map((i) => i.amount));
  if (total.value !== null && items.length) {
    const diff = Math.abs(itemsSum + tax - total.value);
    const diffNoTax = Math.abs(itemsSum - total.value);
    if (diff > 2 && diffNoTax > 2) {
      const unitSum = sum(items.map((i) => i.amount * i.qty));
      const unitPriceFits = Math.abs(unitSum + tax - total.value) <= 2 || Math.abs(unitSum - total.value) <= 2;
      if (items.some((i) => i.qty > 1) && unitPriceFits) {
        for (const i of items) i.amount = i.amount * i.qty;
        warnings.push("Amounts on quantity lines were treated as unit prices because that makes the items add up to the total.");
      } else {
        warnings.push("Line items plus tax do not add up to the total. Items may be missing, or a tip, fee or discount was not captured.");
        total = { ...total, confidence: Math.min(total.confidence, 0.8) };
      }
    } else if (total.confidence < 0.99) {
      total = { ...total, confidence: Math.min(0.99, total.confidence + 0.04), how: `${total.how}; matches the line items` };
    }
  }
  if (items.length === 0) warnings.push("No line items detected. You can add them by hand or leave only the total.");

  const category = guessCategory(merchant.value, items.map((i) => i.description));

  const confidence = Math.max(
    0,
    Math.min(1, (merchant.confidence + date.confidence + total.confidence) / 3 - (items.length === 0 ? 0.05 : 0)),
  );

  return { merchant, date, total, subtotal, tax, items, category, warnings, confidence };
}
