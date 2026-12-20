import { describe, expect, it } from "vitest";
import {
  anomaliesForMonth,
  availableMonths,
  budgetStatus,
  detectAnomalies,
  filterByMonth,
  monthlyTrend,
  shiftMonth,
  summarizeMonth,
  totalsByCategory,
  totalSpend,
} from "../src/lib/stats";
import { buildSampleTransactions } from "../src/lib/sample";
import { defaultSettings } from "../src/lib/storage";
import type { CategoryId, Transaction } from "../src/types";

function tx(over: Partial<Transaction> & { id: string }): Transaction {
  return {
    merchant: "Shop",
    date: "2026-06-10",
    total: 1000,
    tax: 0,
    category: "dining",
    items: [],
    notes: "",
    source: "manual",
    createdAt: "2026-06-10T00:00:00.000Z",
    ...over,
  };
}

const settings = { ...defaultSettings(), monthlyBudget: 100000, categoryBudgets: { dining: 10000 } as Partial<Record<CategoryId, number>> };

describe("totals and month filter", () => {
  const txns = [
    tx({ id: "a", total: 1000, date: "2026-05-30" }),
    tx({ id: "b", total: 2500, date: "2026-06-01", category: "groceries" }),
    tx({ id: "c", total: 500, date: "2026-06-30" }),
  ];
  it("filters by month and sums", () => {
    expect(filterByMonth(txns, "2026-06").map((t) => t.id)).toEqual(["b", "c"]);
    expect(filterByMonth(txns, "all")).toHaveLength(3);
    expect(totalSpend(filterByMonth(txns, "2026-06"))).toBe(3000);
  });
  it("totals by category", () => {
    const t = totalsByCategory(txns);
    expect(t.dining).toBe(1500);
    expect(t.groceries).toBe(2500);
    expect(t.travel).toBe(0);
  });
  it("lists months, newest first, always including the current one", () => {
    expect(availableMonths(txns, "2026-07-02")).toEqual(["2026-07", "2026-06", "2026-05"]);
  });
  it("shifts months across years and builds a trend", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2025-12", 2)).toBe("2026-02");
    const trend = monthlyTrend(txns, "2026-06", 3);
    expect(trend.map((p) => p.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(trend.map((p) => p.spent)).toEqual([0, 1000, 3000]);
  });
});

describe("budget status", () => {
  it("classifies ok / warn / over / none", () => {
    expect(budgetStatus(7999, 10000)).toBe("ok");
    expect(budgetStatus(8000, 10000)).toBe("warn");
    expect(budgetStatus(10000, 10000)).toBe("warn");
    expect(budgetStatus(10001, 10000)).toBe("over");
    expect(budgetStatus(5000, 0)).toBe("none");
  });
  it("summarises a month with category budgets and a projection for the current month", () => {
    const txns = [tx({ id: "a", total: 9000, date: "2026-06-03" }), tx({ id: "b", total: 3000, date: "2026-06-04", category: "groceries" })];
    const s = summarizeMonth(txns, settings, "2026-06", "2026-06-10");
    expect(s.spent).toBe(12000);
    expect(s.budget).toBe(100000);
    expect(s.remaining).toBe(88000);
    expect(s.status).toBe("ok");
    const dining = s.categories.find((c) => c.id === "dining")!;
    expect(dining).toMatchObject({ spent: 9000, budget: 10000, status: "warn", count: 1 });
    expect(s.projected).toBe(Math.round((12000 / 10) * 30));
    expect(summarizeMonth(txns, settings, "2026-06", "2026-07-10").projected).toBeNull();
  });
  it("scales the budget by the number of months in the all-months view", () => {
    const txns = [tx({ id: "a", date: "2026-05-03" }), tx({ id: "b", date: "2026-06-03" })];
    expect(summarizeMonth(txns, settings, "all", "2026-06-10").budget).toBe(200000);
  });
});

describe("anomaly detection", () => {
  const baseline = [1000, 1200, 1100, 900].map((total, i) => tx({ id: `d${i}`, total, date: `2026-05-0${i + 1}`, createdAt: `2026-05-0${i + 1}T00:00:00Z` }));

  it("flags a purchase above 2.5x the category median", () => {
    const big = tx({ id: "big", total: 5000, date: "2026-06-05" });
    const found = detectAnomalies([...baseline, big], settings).filter((a) => a.txId === "big");
    expect(found.map((a) => a.kind)).toEqual(["category-outlier"]);
    expect(found[0].severity).toBe("warn");
    expect(found[0].message).toMatch(/4\.8x/);
  });
  it("marks 5x or more as high severity", () => {
    const huge = tx({ id: "huge", total: 9000, date: "2026-06-05" });
    expect(detectAnomalies([...baseline, huge], settings).find((a) => a.txId === "huge")!.severity).toBe("high");
  });
  it("needs at least three other transactions for a baseline", () => {
    const two = baseline.slice(0, 2);
    const big = tx({ id: "big", total: 5000 });
    expect(detectAnomalies([...two, big], settings).filter((a) => a.kind === "category-outlier")).toEqual([]);
  });
  it("does not flag a small absolute increase", () => {
    const small = tx({ id: "s", total: 2900 }); // 2.6x median 1050 but only 18.50 above -> flagged; use tiny baseline instead
    const tiny = [100, 120, 110, 90].map((total, i) => tx({ id: `t${i}`, total }));
    expect(detectAnomalies([...tiny, tx({ id: "x", total: 600 })], settings).filter((a) => a.kind === "category-outlier")).toEqual([]);
    expect(detectAnomalies([...baseline, small], settings).filter((a) => a.kind === "category-outlier")).toHaveLength(1);
  });
  it("flags a single purchase that is a large share of the monthly budget", () => {
    const a = detectAnomalies([tx({ id: "p", total: 30000, category: "shopping" })], settings);
    expect(a).toEqual([expect.objectContaining({ kind: "budget-share", severity: "warn" })]);
    const b = detectAnomalies([tx({ id: "q", total: 45000, category: "shopping" })], settings);
    expect(b[0].severity).toBe("high");
    expect(detectAnomalies([tx({ id: "r", total: 30000 })], { ...settings, monthlyBudget: 0 })).toEqual([]);
  });
  it("flags later duplicates only", () => {
    const first = tx({ id: "1", merchant: "Cafe Luna", createdAt: "2026-06-10T01:00:00Z" });
    const dup = tx({ id: "2", merchant: "cafe luna ", createdAt: "2026-06-10T02:00:00Z" });
    const found = detectAnomalies([first, dup], settings).filter((a) => a.kind === "duplicate");
    expect(found.map((a) => a.txId)).toEqual(["2"]);
  });
  it("limits results to the selected month", () => {
    const big = tx({ id: "big", total: 5000, date: "2026-06-05" });
    expect(anomaliesForMonth([...baseline, big], settings, "2026-05")).toEqual([]);
    expect(anomaliesForMonth([...baseline, big], settings, "2026-06")).toHaveLength(1);
  });
});

describe("sample data", () => {
  const sample = buildSampleTransactions("2026-06");
  it("is deterministic and spans three months with consistent totals", () => {
    expect(sample).toEqual(buildSampleTransactions("2026-06"));
    expect(new Set(sample.map((t) => t.date.slice(0, 7)))).toEqual(new Set(["2026-06", "2026-05", "2026-04"]));
    for (const t of sample) expect(t.items.reduce((a, i) => a + i.amount, 0) + t.tax).toBe(t.total);
    expect(new Set(sample.map((t) => t.id)).size).toBe(sample.length);
  });
  it("produces a budget alert, a large-purchase anomaly and a duplicate in the current month", () => {
    const s = settings;
    const full = { ...defaultSettings() };
    const summary = summarizeMonth(sample, full, "2026-06", "2026-06-20");
    expect(summary.categories.find((c) => c.id === "dining")!.status).not.toBe("ok");
    const kinds = anomaliesForMonth(sample, s, "2026-06").map((a) => a.kind);
    expect(kinds).toContain("budget-share");
    expect(kinds).toContain("duplicate");
  });
});
