import { CATEGORIES } from "./categories";
import { median, sum } from "./money";
import { todayIso } from "./ids";
import { CATEGORY_IDS, type CategoryId, type MonthFilter, type Settings, type Transaction } from "../types";

export type BudgetStatus = "none" | "ok" | "warn" | "over";

/** Thresholds are intentionally simple and documented in docs/ARCHITECTURE.md. */
export const THRESHOLDS = {
  warnPct: 0.8,
  outlierMultiple: 2.5,
  outlierHighMultiple: 5,
  outlierMinBaseline: 3,
  outlierMinExtra: 1000, // at least 10.00 above the baseline median
  budgetSharePct: 0.25,
  budgetShareHighPct: 0.4,
} as const;

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function filterByMonth(txns: Transaction[], month: MonthFilter): Transaction[] {
  return month === "all" ? txns : txns.filter((t) => monthKey(t.date) === month);
}

export function totalSpend(txns: Transaction[]): number {
  return sum(txns.map((t) => t.total));
}

export function totalsByCategory(txns: Transaction[]): Record<CategoryId, number> {
  const out = Object.fromEntries(CATEGORY_IDS.map((id) => [id, 0])) as Record<CategoryId, number>;
  for (const t of txns) out[t.category] += t.total;
  return out;
}

export function budgetStatus(spent: number, budget: number): BudgetStatus {
  if (budget <= 0) return "none";
  if (spent > budget) return "over";
  if (spent >= budget * THRESHOLDS.warnPct) return "warn";
  return "ok";
}

export interface CategoryStat {
  id: CategoryId;
  label: string;
  color: string;
  spent: number;
  budget: number;
  /** spent / budget, or 0 when no budget */
  ratio: number;
  status: BudgetStatus;
  count: number;
}

export interface MonthSummary {
  month: MonthFilter;
  spent: number;
  budget: number;
  remaining: number;
  ratio: number;
  status: BudgetStatus;
  count: number;
  categories: CategoryStat[];
  /** Linear month-end projection; only for the current month. */
  projected: number | null;
  daysIntoMonth: number | null;
  daysInMonth: number | null;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

export function summarizeMonth(
  all: Transaction[],
  settings: Settings,
  month: MonthFilter,
  today: string = todayIso(),
): MonthSummary {
  const txns = filterByMonth(all, month);
  const spent = totalSpend(txns);
  const monthsShown = month === "all" ? Math.max(1, new Set(all.map((t) => monthKey(t.date))).size) : 1;
  const budget = settings.monthlyBudget * monthsShown;
  const byCat = totalsByCategory(txns);
  const categories: CategoryStat[] = CATEGORIES.map((c) => {
    const catBudget = (settings.categoryBudgets[c.id] ?? 0) * monthsShown;
    return {
      id: c.id,
      label: c.label,
      color: c.color,
      spent: byCat[c.id],
      budget: catBudget,
      ratio: catBudget > 0 ? byCat[c.id] / catBudget : 0,
      status: budgetStatus(byCat[c.id], catBudget),
      count: txns.filter((t) => t.category === c.id).length,
    };
  });

  let projected: number | null = null;
  let daysInto: number | null = null;
  let dim: number | null = null;
  if (month !== "all" && month === monthKey(today)) {
    dim = daysInMonth(month);
    daysInto = Math.max(1, Number(today.slice(8, 10)));
    projected = Math.round((spent / daysInto) * dim);
  }
  return {
    month,
    spent,
    budget,
    remaining: budget - spent,
    ratio: budget > 0 ? spent / budget : 0,
    status: budgetStatus(spent, budget),
    count: txns.length,
    categories,
    projected,
    daysIntoMonth: daysInto,
    daysInMonth: dim,
  };
}

export function availableMonths(txns: Transaction[], today: string = todayIso()): string[] {
  const set = new Set(txns.map((t) => monthKey(t.date)));
  set.add(monthKey(today));
  return [...set].sort().reverse();
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(month: string): string {
  if (month === "all") return "All months";
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

export interface TrendPoint {
  month: string;
  spent: number;
}

export function monthlyTrend(txns: Transaction[], endMonth: string, count = 6): TrendPoint[] {
  const out: TrendPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const month = shiftMonth(endMonth, -i);
    out.push({ month, spent: totalSpend(filterByMonth(txns, month)) });
  }
  return out;
}

export type AnomalyKind = "category-outlier" | "budget-share" | "duplicate";

export interface Anomaly {
  txId: string;
  kind: AnomalyKind;
  severity: "warn" | "high";
  message: string;
}

/**
 * Three transparent rules:
 * 1. category-outlier: total > 2.5x the median of the other transactions in the same category
 *    (needs at least 3 others, and at least 10.00 above the median). >5x is "high".
 * 2. budget-share: a single purchase uses >=25% of the monthly budget (>=40% is "high").
 * 3. duplicate: same merchant, date and total as an earlier entry.
 */
export function detectAnomalies(txns: Transaction[], settings: Settings): Anomaly[] {
  const out: Anomaly[] = [];
  const seen = new Map<string, string>();
  const ordered = [...txns].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const t of ordered) {
    const key = `${t.merchant.trim().toLowerCase()}|${t.date}|${t.total}`;
    if (seen.has(key)) {
      out.push({ txId: t.id, kind: "duplicate", severity: "warn", message: `Possible duplicate of another ${t.merchant} entry on ${t.date} for the same amount.` });
    } else seen.set(key, t.id);
  }
  for (const t of txns) {
    const others = txns.filter((o) => o.id !== t.id && o.category === t.category).map((o) => o.total);
    if (others.length >= THRESHOLDS.outlierMinBaseline) {
      const base = median(others);
      if (base > 0 && t.total > base * THRESHOLDS.outlierMultiple && t.total - base >= THRESHOLDS.outlierMinExtra) {
        const mult = t.total / base;
        out.push({
          txId: t.id,
          kind: "category-outlier",
          severity: mult >= THRESHOLDS.outlierHighMultiple ? "high" : "warn",
          message: `${mult.toFixed(1)}x the usual ${t.category} purchase (median of ${others.length} others).`,
        });
      }
    }
    if (settings.monthlyBudget > 0) {
      const share = t.total / settings.monthlyBudget;
      if (share >= THRESHOLDS.budgetSharePct) {
        out.push({
          txId: t.id,
          kind: "budget-share",
          severity: share >= THRESHOLDS.budgetShareHighPct ? "high" : "warn",
          message: `Single purchase uses ${Math.round(share * 100)}% of the monthly budget.`,
        });
      }
    }
  }
  return out;
}

export function anomaliesForMonth(txns: Transaction[], settings: Settings, month: MonthFilter): Anomaly[] {
  const ids = new Set(filterByMonth(txns, month).map((t) => t.id));
  return detectAnomalies(txns, settings).filter((a) => ids.has(a.txId));
}
