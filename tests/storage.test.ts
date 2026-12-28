import { beforeEach, describe, expect, it } from "vitest";
import {
  CORRUPT_KEY,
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
const emptyStore = () => new MemoryStorage();
beforeEach(() => {
  store = new MemoryStorage();
});

const data = (): AppData => ({ ...emptyData(), transactions: buildSampleTransactions("2026-06").slice(0, 5) });

describe("localStorage persistence", () => {
  it("returns an empty ledger when nothing is stored", () => {
    expect(loadData(store).data).toEqual(emptyData());
  });
  it("round-trips data", () => {
    const d = data();
    expect(saveData(d, store)).toBe(true);
    expect(loadData(store).data).toEqual(d);
  });
  it("recovers from corrupt JSON and wrong shapes instead of throwing", () => {
    store.setItem(STORAGE_KEY, "{nope");
    expect(loadData(store).data).toEqual(emptyData());
    store.setItem(STORAGE_KEY, JSON.stringify({ version: 2 }));
    expect(loadData(store).data).toEqual(emptyData());
  });
  it("reports a failed write (quota) without throwing", () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
    expect(saveData(data(), full)).toBe(false);
  });
  it("clears", () => {
    saveData(data(), store);
    clearData(store);
    expect(loadData(store).data).toEqual(emptyData());
  });
  it("works with no storage at all", () => {
    expect(loadData(null).data).toEqual(emptyData());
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

describe("audit regressions: storage", () => {
  const tx = (merchant: string, date = "2026-03-01") => ({ id: merchant, merchant, date, total: 100, category: "other" });

  it("F1a: truncated JSON is kept under the corrupt key and reported", () => {
    const raw = '{"version":1,"transactions":[{"id":"a","merchant":"My Real Cafe"';
    store.setItem(STORAGE_KEY, raw);
    const r = loadData(store);
    expect(r.data).toEqual(emptyData());
    expect(r.problem).toMatch(/could not be read/);
    expect(store.getItem(CORRUPT_KEY)).toBe(raw);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("F1b: a newer data version is kept, not overwritten", () => {
    const raw = JSON.stringify({ version: 2, settings: {}, transactions: [tx("My Real Cafe")] });
    store.setItem(STORAGE_KEY, raw);
    const r = loadData(store);
    expect(r.data.transactions).toEqual([]);
    expect(r.problem).toMatch(/version/i);
    expect(store.getItem(CORRUPT_KEY)).toBe(raw);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("F1c: skipped receipts are counted and the original is kept", () => {
    const raw = JSON.stringify({ version: 1, settings: {}, transactions: [tx("Good"), tx("Bad", "2026-13-45"), tx("Good2")] });
    store.setItem(STORAGE_KEY, raw);
    const r = loadData(store);
    expect(r.data.transactions.map((t) => t.merchant)).toEqual(["Good", "Good2"]);
    expect(r.skipped).toBe(1);
    expect(r.problem).toMatch(/1 saved receipt/);
    expect(store.getItem(CORRUPT_KEY)).toBe(raw);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("F1: a clean load has no problem and writes no backup", () => {
    saveData(data(), store);
    const r = loadData(store);
    expect(r.problem).toBeNull();
    expect(store.getItem(CORRUPT_KEY)).toBeNull();
  });
  it("F1: an earlier backup is never overwritten", () => {
    store.setItem(CORRUPT_KEY, "older backup");
    store.setItem(STORAGE_KEY, "{nope");
    loadData(store);
    expect(store.getItem(CORRUPT_KEY)).toBe("older backup");
    expect(store.getItem(`${CORRUPT_KEY}:2`)).toBe("{nope");
  });
  it("F1: loading twice does not pile up identical backups", () => {
    store.setItem(STORAGE_KEY, "{nope");
    loadData(store);
    loadData(store);
    expect(store.getItem(`${CORRUPT_KEY}:2`)).toBeNull();
  });

  it("R8: stored null, {} and a missing version get plain-language notices", () => {
    for (const raw of ["null", "{}", "[]", JSON.stringify({ transactions: [] }), JSON.stringify({ app: "other", version: 1, transactions: [] })]) {
      store.setItem(STORAGE_KEY, raw);
      const p = loadData(store).problem ?? "";
      expect(p, raw).toMatch(/not in the format Receipt Ledger saves/);
      expect(p, raw).not.toMatch(/file|export|undefined|JSON object/i);
    }
    store.setItem(STORAGE_KEY, JSON.stringify({ version: 2, transactions: [] }));
    expect(loadData(store).problem).toMatch(/different version of the app \(version 2\)/);
  });
  it("R3: the unreadable original is returned so the app can offer it for download", () => {
    store.setItem(STORAGE_KEY, "{nope");
    const r = loadData(store);
    expect(r.original).toBe("{nope");
    expect(r.backupFailed).toBe(false);
    expect(loadData(emptyStore()).original).toBeNull();
  });
  it("R4: a failed backup write is reported so autosave can wait", () => {
    const noBackup = { getItem: (k: string) => (k === STORAGE_KEY ? "{nope" : null), setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
    const r = loadData(noBackup);
    expect(r.backupFailed).toBe(true);
    expect(r.original).toBe("{nope");
    expect(r.problem).toMatch(/backup copy could not be written/);
  });

  it("F9: imported ids are restricted to a safe pattern", () => {
    const id = (v: unknown) => sanitizeTransaction({ id: v, merchant: "m", date: "2026-01-01", total: 100 })!.id;
    expect(id("abc-123_X")).toBe("abc-123_X");
    for (const bad of ["=cmd|' /C calc'!A0", 'id,with"quote', "a\nb", "x".repeat(65), "", "has space"]) {
      const out = id(bad);
      expect(out, String(bad)).not.toBe(bad);
      expect(out).toMatch(/^[\w-]{1,64}$/);
    }
    expect(id("x".repeat(64))).toHaveLength(64);
    const item = sanitizeTransaction({ merchant: "m", date: "2026-01-01", total: 100, items: [{ id: "=1+1", description: "d", amount: 100 }] })!.items[0];
    expect(item.id).toMatch(/^[\w-]{1,64}$/);
  });
});
