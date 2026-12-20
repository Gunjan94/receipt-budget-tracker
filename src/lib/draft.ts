import type { CategoryId, Transaction, TransactionSource } from "../types";
import { parseAmount, sum, toDecimal } from "./money";
import { uid } from "./ids";
import type { ParsedReceipt } from "./parser";

/** Editable, string-typed form state for a receipt. Converted to a Transaction only after validation. */
export interface DraftItem {
  id: string;
  description: string;
  qty: string;
  amount: string;
}

export interface Draft {
  id: string | null;
  merchant: string;
  date: string;
  category: CategoryId;
  total: string;
  tax: string;
  notes: string;
  items: DraftItem[];
  source: TransactionSource;
  createdAt: string | null;
}

export function emptyDraft(today: string): Draft {
  return { id: null, merchant: "", date: today, category: "other", total: "", tax: "", notes: "", items: [], source: "manual", createdAt: null };
}

export function draftFromParsed(p: ParsedReceipt, source: TransactionSource): Draft {
  return {
    id: null,
    merchant: p.merchant.value,
    date: p.date.value,
    category: p.category.id,
    total: p.total.value === null ? "" : toDecimal(p.total.value),
    tax: p.tax ? toDecimal(p.tax) : "",
    notes: "",
    items: p.items.map((i) => ({ id: uid(), description: i.description, qty: String(i.qty), amount: toDecimal(i.amount) })),
    source,
    createdAt: null,
  };
}

export function draftFromTransaction(t: Transaction): Draft {
  return {
    id: t.id,
    merchant: t.merchant,
    date: t.date,
    category: t.category,
    total: toDecimal(t.total),
    tax: t.tax ? toDecimal(t.tax) : "",
    notes: t.notes,
    items: t.items.map((i) => ({ id: i.id, description: i.description, qty: String(i.qty), amount: toDecimal(i.amount) })),
    source: t.source,
    createdAt: t.createdAt,
  };
}

export type DraftResult = { ok: true; transaction: Transaction } | { ok: false; errors: string[] };

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 1990 && y <= 2100;
}

export function draftToTransaction(d: Draft, now: Date = new Date()): DraftResult {
  const errors: string[] = [];
  const merchant = d.merchant.trim();
  if (!merchant) errors.push("Merchant is required.");
  if (!validDate(d.date)) errors.push("Date must be a real date (YYYY-MM-DD).");
  const total = parseAmount(d.total);
  if (total === null || total <= 0) errors.push("Total must be an amount greater than zero.");
  const tax = d.tax.trim() === "" ? 0 : parseAmount(d.tax);
  if (tax === null || tax < 0) errors.push("Tax must be zero or a positive amount.");

  const items: Transaction["items"] = [];
  d.items.forEach((it, idx) => {
    const desc = it.description.trim();
    const blank = !desc && it.amount.trim() === "";
    if (blank) return;
    const amount = parseAmount(it.amount);
    const qty = it.qty.trim() === "" ? 1 : Number(it.qty);
    if (!desc) errors.push(`Item ${idx + 1} needs a description.`);
    if (amount === null) errors.push(`Item ${idx + 1} needs a valid amount.`);
    if (!Number.isFinite(qty) || qty <= 0) errors.push(`Item ${idx + 1} needs a quantity above zero.`);
    if (desc && amount !== null && Number.isFinite(qty) && qty > 0) items.push({ id: it.id, description: desc, qty, amount });
  });
  if (errors.length || total === null || tax === null) return { ok: false, errors };
  return {
    ok: true,
    transaction: {
      id: d.id ?? uid(),
      merchant,
      date: d.date,
      total,
      tax,
      category: d.category,
      items,
      notes: d.notes.trim(),
      source: d.source,
      createdAt: d.createdAt ?? now.toISOString(),
    },
  };
}

/** items + tax compared with the total: how far apart they are, in cents (null if not comparable). */
export function reconcile(d: Draft): { itemsSum: number; tax: number; total: number; diff: number } | null {
  const total = parseAmount(d.total);
  if (total === null) return null;
  const amounts = d.items.map((i) => parseAmount(i.amount)).filter((a): a is number => a !== null);
  if (amounts.length === 0) return null;
  const tax = d.tax.trim() === "" ? 0 : (parseAmount(d.tax) ?? 0);
  const itemsSum = sum(amounts);
  return { itemsSum, tax, total, diff: total - (itemsSum + tax) };
}
