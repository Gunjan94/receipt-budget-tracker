import { describe, expect, it } from "vitest";
import { draftFromParsed, draftFromTransaction, draftToTransaction, emptyDraft, reconcile } from "../src/lib/draft";
import { parseReceiptText } from "../src/lib/parser";
import { buildSampleTransactions } from "../src/lib/sample";

const text = "Corner Cafe\n2026-02-03\n2 x Latte 9.00\nCake 4.50\nTAX 1.00\nTOTAL 14.50";

describe("draft <-> transaction", () => {
  it("turns a parse into a saveable transaction", () => {
    const parsed = parseReceiptText(text, { today: "2026-06-01" });
    const d = draftFromParsed(parsed, "text");
    expect(d).toMatchObject({ merchant: "Corner Cafe", date: "2026-02-03", total: "14.50", tax: "1.00", category: "dining" });
    const r = draftToTransaction(d, new Date("2026-06-01T00:00:00Z"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.transaction).toMatchObject({ total: 1450, tax: 100, source: "text", createdAt: "2026-06-01T00:00:00.000Z" });
      expect(r.transaction.items).toHaveLength(2);
    }
  });
  it("reflects user edits", () => {
    const d = draftFromParsed(parseReceiptText(text, { today: "2026-06-01" }), "text");
    d.merchant = "  Edited Cafe ";
    d.total = "20";
    d.category = "groceries";
    d.items.push({ id: "blank", description: "", qty: "1", amount: "" });
    const r = draftToTransaction(d);
    expect(r.ok && r.transaction).toMatchObject({ merchant: "Edited Cafe", total: 2000, category: "groceries" });
    expect(r.ok && r.transaction.items).toHaveLength(2);
  });
  it("collects every validation error", () => {
    const d = emptyDraft("2026-06-01");
    d.date = "2026-02-30";
    d.total = "0";
    d.tax = "-1";
    d.items = [{ id: "1", description: "", qty: "1", amount: "5.00" }, { id: "2", description: "x", qty: "0", amount: "zzz" }];
    const r = draftToTransaction(d);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const all = r.errors.join(" | ");
      for (const part of ["Merchant is required", "real date", "greater than zero", "Tax must", "Item 1 needs a description", "Item 2 needs a valid amount", "Item 2 needs a quantity"]) {
        expect(all).toContain(part);
      }
    }
  });
  it("keeps id and createdAt when editing an existing transaction", () => {
    const t = buildSampleTransactions("2026-06")[0];
    const r = draftToTransaction(draftFromTransaction(t));
    expect(r.ok && r.transaction).toEqual(t);
  });
  it("reconciles items + tax against the total", () => {
    const d = draftFromParsed(parseReceiptText(text, { today: "2026-06-01" }), "text");
    expect(reconcile(d)).toMatchObject({ itemsSum: 1350, tax: 100, total: 1450, diff: 0 });
    d.total = "20.00";
    expect(reconcile(d)?.diff).toBe(550);
    expect(reconcile(emptyDraft("2026-06-01"))).toBeNull();
  });
});
