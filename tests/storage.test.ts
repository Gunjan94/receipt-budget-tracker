import { beforeEach, describe, expect, it } from "vitest";
import {
  STORAGE_KEY,
  clearData,
  defaultSettings,
  emptyData,
  loadData,
  parseDataJson,
  sanitizeTransaction,
  saveData,
  serializeData,
  validateAppData,
} from "../src/lib/storage";
import { buildSampleTransactions } from "../src/lib/sample";
import type { AppData } from "../src/types";

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
});

const data = (): AppData => ({ ...emptyData(), transactions: buildSampleTransactions("2026-06").slice(0, 5) });

describe("localStorage persistence", () => {
  it("returns an empty ledger when nothing is stored", () => {
    expect(loadData(store)).toEqual(emptyData());
  });
  it("round-trips data", () => {
    const d = data();
    expect(saveData(d, store)).toBe(true);
    expect(loadData(store)).toEqual(d);
  });
  it("recovers from corrupt JSON and wrong shapes instead of throwing", () => {
    store.setItem(STORAGE_KEY, "{nope");
    expect(loadData(store)).toEqual(emptyData());
    store.setItem(STORAGE_KEY, JSON.stringify({ version: 2 }));
    expect(loadData(store)).toEqual(emptyData());
  });
  it("reports a failed write (quota) without throwing", () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
    expect(saveData(data(), full)).toBe(false);
  });
  it("clears", () => {
    saveData(data(), store);
    clearData(store);
    expect(loadData(store)).toEqual(emptyData());
  });
  it("works with no storage at all", () => {
    expect(loadData(null)).toEqual(emptyData());
    expect(saveData(data(), null)).toBe(false);
  });
});

describe("JSON export / import", () => {
  it("round-trips through serialize and parse", () => {
    const d = data();
    const { data: back, skipped } = parseDataJson(serializeData(d, "2026-06-20T00:00:00Z"));
    expect(skipped).toBe(0);
    expect(back).toEqual(d);
    expect(JSON.parse(serializeData(d))).toMatchObject({ app: "receipt-ledger", version: 1 });
  });
  it("rejects files that are not Receipt Ledger data", () => {
    expect(() => parseDataJson("not json")).toThrow(/not valid JSON/);
    expect(() => parseDataJson("[]")).toThrow(/JSON object/);
    expect(() => parseDataJson(JSON.stringify({ app: "other", version: 1, transactions: [] }))).toThrow(/not exported by Receipt Ledger/);
    expect(() => parseDataJson(JSON.stringify({ version: 9, transactions: [] }))).toThrow(/Unsupported data version/);
    expect(() => parseDataJson(JSON.stringify({ version: 1 }))).toThrow(/no transactions/);
  });
  it("skips invalid and duplicate-id transactions and counts them", () => {
    const good = data().transactions[0];
    const payload = {
      version: 1,
      settings: { currency: "XXX", monthlyBudget: -5 },
      transactions: [good, good, { ...good, id: "bad-date", date: "2026-13-45" }, { merchant: "x" }, null, { ...good, id: "bad-total", total: "12" }],
    };
    const { data: out, skipped } = validateAppData(payload);
    expect(out.transactions).toHaveLength(1);
    expect(skipped).toBe(5);
    expect(out.settings.currency).toBe("USD");
    expect(out.settings.monthlyBudget).toBe(defaultSettings().monthlyBudget);
  });
  it("sanitizes unknown categories and sources and clamps text", () => {
    const t = sanitizeTransaction({ merchant: "  Shop  ", date: "2026-01-02", total: 100.4, category: "bogus", source: "alien", items: [{ description: "x", amount: 100, qty: -2 }, { amount: "no" }] })!;
    expect(t).toMatchObject({ merchant: "Shop", total: 100, category: "other", source: "manual", tax: 0 });
    expect(t.items).toHaveLength(1);
    expect(t.items[0].qty).toBe(1);
  });
});
