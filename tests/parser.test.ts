import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { findAmounts, parseReceiptText } from "../src/lib/parser";
import { parseAmount, toDecimal } from "../src/lib/money";
import { guessCategory } from "../src/lib/categories";
import { csvToReceiptText, parseCsv } from "../src/lib/csvReceipt";

const fixture = (name: string) => readFileSync(resolve(process.cwd(), "e2e/fixtures", name), "utf8");
const opts = { today: "2026-06-15" };

describe("parseAmount", () => {
  it("parses receipt amounts strictly", () => {
    expect(parseAmount("12.50", true)).toBe(1250);
    expect(parseAmount("$1,234.56", true)).toBe(123456);
    expect(parseAmount("12,50", true)).toBe(1250);
    expect(parseAmount("1.234,56", true)).toBe(123456);
    expect(parseAmount("(5.00)", true)).toBe(-500);
    expect(parseAmount("-2.00", true)).toBe(-200);
    expect(parseAmount("12", true)).toBeNull();
    expect(parseAmount("abc", true)).toBeNull();
  });
  it("accepts looser user input", () => {
    expect(parseAmount("12")).toBe(1200);
    expect(parseAmount("12.5")).toBe(1250);
    expect(parseAmount("1,234")).toBe(123400);
    expect(parseAmount("")).toBeNull();
  });
  it("formats decimals", () => {
    expect(toDecimal(1250)).toBe("12.50");
    expect(toDecimal(-5)).toBe("-0.05");
  });
});

describe("findAmounts", () => {
  it("ignores dates, percentages and phone-like numbers", () => {
    expect(findAmounts("Date 12.05.2024 GST 9.00% Tel 555-0142")).toEqual([]);
    expect(findAmounts("Latte 2 x 4.50   9.00").map((a) => a.cents)).toEqual([450, 900]);
  });
  it("reads currency symbols and negatives", () => {
    expect(findAmounts("Discount  -S$2.00").map((a) => a.cents)).toEqual([-200]);
    expect(findAmounts("Total €45,90").map((a) => a.cents)).toEqual([4590]);
  });
  it("does not treat a spaced hyphen as a minus sign", () => {
    expect(findAmounts("Latte - 4.50").map((a) => a.cents)).toEqual([450]);
  });
});

describe("parseReceiptText on the text fixture", () => {
  const r = parseReceiptText(fixture("sample-receipt.txt"), opts);
  it("finds merchant, date and total", () => {
    expect(r.merchant.value).toBe("Greenfield Market");
    expect(r.merchant.confidence).toBeGreaterThan(0.8);
    expect(r.date.value).toBe("2026-03-14");
    expect(r.total.value).toBe(2589);
    expect(r.subtotal).toBe(2375);
    expect(r.tax).toBe(214);
  });
  it("extracts five line items and excludes totals/payment lines", () => {
    expect(r.items.map((i) => i.description)).toEqual(["Organic Bananas", "Oat Milk 1L", "Free Range Eggs", "Cheddar Cheese", "Sparkling Water"]);
    expect(r.items[1]).toMatchObject({ qty: 2, amount: 640 });
    expect(r.items.reduce((a, i) => a + i.amount, 0)).toBe(2375);
  });
  it("has no reconciliation warning and suggests groceries", () => {
    expect(r.warnings).toEqual([]);
    expect(r.category.id).toBe("groceries");
    expect(r.confidence).toBeGreaterThan(0.85);
  });
});

describe("date handling", () => {
  it("handles several formats", () => {
    const d = (s: string, o = opts) => parseReceiptText(`Shop\n${s}\nTOTAL 1.00`, o).date.value;
    expect(d("2025-12-31")).toBe("2025-12-31");
    expect(d("Date: 31/12/2025")).toBe("2025-12-31");
    expect(d("12/31/2025")).toBe("2025-12-31");
    expect(d("5 Jan 2026")).toBe("2026-01-05");
    expect(d("March 7, 2026")).toBe("2026-03-07");
    expect(d("07-03-26")).toBe("2026-03-07");
  });
  it("flags ambiguous dates and honours the date-order option", () => {
    const dmy = parseReceiptText("Shop\n03/04/2026\nTOTAL 1.00", { ...opts, dateOrder: "DMY" });
    const mdy = parseReceiptText("Shop\n03/04/2026\nTOTAL 1.00", { ...opts, dateOrder: "MDY" });
    expect(dmy.date.value).toBe("2026-04-03");
    expect(mdy.date.value).toBe("2026-03-04");
    expect(dmy.warnings.join(" ")).toMatch(/ambiguous/i);
    expect(dmy.date.confidence).toBeLessThan(0.7);
  });
  it("defaults to today with a warning when no date exists", () => {
    const r = parseReceiptText("Shop\nTOTAL 1.00", opts);
    expect(r.date.value).toBe("2026-06-15");
    expect(r.date.confidence).toBe(0);
    expect(r.warnings.join(" ")).toMatch(/No date/);
  });
  it("ignores implausible years and warns on future dates", () => {
    expect(parseReceiptText("Shop\n1999-01-01\nTOTAL 1.00", opts).date.confidence).toBe(0);
    expect(parseReceiptText("Shop\n2026-12-01\nTOTAL 1.00", opts).warnings.join(" ")).toMatch(/future/);
  });
});

describe("total detection", () => {
  it("prefers grand total over total, and ignores subtotal/total savings", () => {
    const r = parseReceiptText("Shop\nSubtotal 10.00\nTotal savings 1.00\nTotal 11.50\nGrand Total 11.60", opts);
    expect(r.total.value).toBe(1160);
  });
  it("reads a total whose amount is on the next line", () => {
    expect(parseReceiptText("Shop\nTOTAL\n42.10", opts).total.value).toBe(4210);
  });
  it("falls back to the largest amount with low confidence", () => {
    const r = parseReceiptText("Shop\nWidget 4.00\nGadget 9.00", opts);
    expect(r.total.value).toBe(900);
    expect(r.total.confidence).toBeLessThan(0.5);
    expect(r.warnings.join(" ")).toMatch(/largest amount/);
  });
  it("reports a missing total", () => {
    const r = parseReceiptText("Just words here\nand more words", opts);
    expect(r.total.value).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/No total/);
  });
});

describe("line items", () => {
  it("handles qty forms, discounts, and wrapped descriptions", () => {
    const text = ["Corner Bistro", "2024-05-02", "2 x Latte 9.00", "Pasta x2 24.00", "Wrapped Item Name", "   1  7.50", "Coupon 2.00", "TOTAL 38.50"].join("\n");
    const r = parseReceiptText(text, opts);
    expect(r.items).toEqual([
      { description: "Latte", qty: 2, amount: 900 },
      { description: "Pasta", qty: 2, amount: 2400 },
      { description: "Wrapped Item Name", qty: 1, amount: 750 },
      { description: "Coupon", qty: 1, amount: -200 },
    ]);
    expect(r.total.value).toBe(3850);
    expect(r.warnings).toEqual([]);
  });
  it("warns when items do not add up", () => {
    const r = parseReceiptText("Shop\n2025-01-02\nApple 1.00\nPear 2.00\nTOTAL 9.00", opts);
    expect(r.warnings.join(" ")).toMatch(/do not add up/);
    expect(r.total.confidence).toBeLessThanOrEqual(0.8);
  });
  it("treats qty-line amounts as unit prices when that reconciles", () => {
    const r = parseReceiptText("Shop\n2025-01-02\n3 x Pen 2.00\nTOTAL 6.00", opts);
    expect(r.items[0]).toMatchObject({ qty: 3, amount: 600 });
    expect(r.warnings.join(" ")).toMatch(/unit prices/);
  });
  it("keeps the leading-number rule from eating units like 12 oz", () => {
    const r = parseReceiptText("Shop\n2025-01-02\n12 oz Latte 5.00\nTOTAL 5.00", opts);
    expect(r.items[0]).toMatchObject({ description: "12 oz Latte", qty: 1 });
  });
});

describe("merchant detection", () => {
  it("skips receipt headers and title-cases shouting names", () => {
    const r = parseReceiptText("TAX INVOICE\nWelcome!\nBLUE HERON COFFEE\nTel 555 1234\nTOTAL 4.00", opts);
    expect(r.merchant.value).toBe("Blue Heron Coffee");
  });
  it("uses explicit merchant lines", () => {
    expect(parseReceiptText("Merchant: ACME CORP\nTOTAL 4.00", opts).merchant).toMatchObject({ value: "Acme Corp", confidence: 0.95 });
  });
  it("warns when nothing looks like a merchant", () => {
    expect(parseReceiptText("12345\n2025-01-01\nTOTAL 1.00", opts).warnings.join(" ")).toMatch(/Merchant not found/);
  });
});

describe("empty and category", () => {
  it("handles empty text", () => {
    const r = parseReceiptText("   \n\n", opts);
    expect(r.confidence).toBe(0);
    expect(r.warnings[0]).toMatch(/No text/);
  });
  it("scores category keywords with an explanation", () => {
    expect(guessCategory("Copper Kettle Cafe", ["Flat white"])).toMatchObject({ id: "dining" });
    expect(guessCategory("Acme", ["Widget"])).toMatchObject({ id: "other", confidence: 0.2 });
    expect(guessCategory("Harbor Pharmacy", []).reason).toMatch(/pharmacy/);
    expect(guessCategory("Embark Inc", []).id).toBe("other");
  });
});

describe("CSV receipts", () => {
  it("parses quoted CSV", () => {
    expect(parseCsv('a,"b,c","d ""q"""\r\n1,2,3\n')).toEqual([["a", "b,c", 'd "q"'], ["1", "2", "3"]]);
  });
  it("turns a recognised CSV into line items", () => {
    const { text, structured } = csvToReceiptText(fixture("sample-items.csv"));
    expect(structured).toBe(true);
    const r = parseReceiptText(text, opts);
    expect(r.merchant.value).toBe("Greenfield Market");
    expect(r.date.value).toBe("2026-03-14");
    expect(r.items).toHaveLength(5);
    expect(r.total.value).toBe(2375);
    expect(r.items.find((i) => i.description === "Oat Milk 1L")).toMatchObject({ qty: 2, amount: 640 });
  });
  it("falls back to joining cells for unknown headers", () => {
    const { text, structured } = csvToReceiptText("Shop\nLatte,4.50\nTotal,4.50");
    expect(structured).toBe(false);
    expect(parseReceiptText(text, opts).total.value).toBe(450);
  });
});

// Regression tests for the audit findings. Each input is the exact text from the audit report.
describe("audit regressions: parser", () => {
  const at = { today: "2026-03-20" };

  it("F3: reads dot leaders glued to the amount", () => {
    expect(findAmounts("Total....4.70").map((a) => a.cents)).toEqual([470]);
    expect(findAmounts("Item ....3.50").map((a) => a.cents)).toEqual([350]);
    expect(findAmounts("Total .... 4.70").map((a) => a.cents)).toEqual([470]);
    const r = parseReceiptText("KOPITIAM\nChicken Rice.....3.50\nIced Tea......1.20\nTOTAL.....4.70", at);
    expect(r.total).toMatchObject({ value: 470 });
    expect(r.total.how).not.toMatch(/Largest/);
    expect(r.items.map((i) => [i.description, i.amount])).toEqual([["Chicken Rice", 350], ["Iced Tea", 120]]);
  });

  it("F4: an item name that starts like a month is not a date", () => {
    const r = parseReceiptText("PIZZA\n12/03/2026 19:00\n2 Marinara 12.50\nTotal 25.00", at);
    expect(r.date.value).toBe("2026-03-12");
    const r2 = parseReceiptText("PIZZA PLACE\n12/03/2026 19:00\n1 Margherita 14.00\n2 Coke 5.00\nSubtotal 19.00\nGST 1.71\nTotal 20.71", at);
    expect(r2.date.value).toBe("2026-03-12");
    expect(r2.date.how).not.toMatch(/Named-month/);
  });
  it("F4: real month names and abbreviations still parse", () => {
    for (const line of ["14 Mar 2026", "14 March 2026", "14th Sept 2025", "Mar 14, 2026", "14-Dec-26", "3 Sep. 2025"]) {
      const r = parseReceiptText(`Shop\n${line}\nTotal 1.00`, at);
      expect(r.date.how, line).toMatch(/Named-month/);
    }
    expect(parseReceiptText("Shop\n14 Sept 2025\nTotal 1.00", at).date.value).toBe("2025-09-14");
    expect(parseReceiptText("Shop\n14 Marz 2026\nTotal 1.00", at).date.how).toMatch(/No date/);
  });

  it("F5: a purchase date beats an expiry or return-by date", () => {
    const text = "SHOP\n12/03/2026\nItem 10.00\nTotal 10.00\nVoucher valid until 31/12/2026\nReturn by 30/04/2026";
    expect(parseReceiptText(text, at).date.value).toBe("2026-03-12");
    const past = "SHOP\n12/03/2026\nItem 10.00\nTotal 10.00\nVoucher valid until 15/03/2026";
    expect(parseReceiptText(past, at).date.value).toBe("2026-03-12");
    // an expiry date alone is still better than nothing
    expect(parseReceiptText("SHOP\nValid until 15/03/2026\nTotal 10.00", at).date.value).toBe("2026-03-15");
  });

  it("F6: a later 'Total GST' or 'Total Excl' line does not become the total", () => {
    expect(parseReceiptText("Shop\nItem 10.00\nGST 0.90\nTotal 10.90\nTotal GST 0.90", at).total.value).toBe(1090);
    const r = parseReceiptText("Shop\nItem 10.00\nTotal Incl GST 10.90\nTotal Excl GST 10.00\nGST 0.90", at);
    expect(r.total.value).toBe(1090);
  });

  it("F7: a space as thousands separator is one amount", () => {
    expect(findAmounts("Total 1 299.00").map((a) => a.cents)).toEqual([129900]);
    const r = parseReceiptText("Shop\nTV S$1 299.00\nTotal 1 299.00", at);
    expect(r.total.value).toBe(129900);
    expect(r.items.map((i) => [i.description, i.amount])).toEqual([["TV", 129900]]);
    expect(findAmounts("Coffee 3.50 4.20").map((a) => a.cents)).toEqual([350, 420]);
  });

  it("F8: Singapore payment lines are not items and can supply a total", () => {
    for (const pay of ["NETS 5.00", "PayNow 5.00", "GrabPay 5.00", "Apple Pay 5.00", "Google Pay 5.00", "PayLah 5.00", "EZ-Link 5.00", "ezlink 5.00", "FAVE 5.00"]) {
      const r = parseReceiptText(`FAIRPRICE\nItem 5.00\nTotal 5.00\n${pay}`, at);
      expect(r.items.map((i) => i.description), pay).toEqual(["Item"]);
      expect(r.warnings.join(" "), pay).not.toMatch(/do not add up/);
    }
    const noTotal = parseReceiptText("Shop\nItem 5.00\nNETS 5.00", at);
    expect(noTotal.total.value).toBe(500);
    expect(noTotal.total.how).toMatch(/Payment line/);
  });

  it("F10: CSV price is a unit price when a qty column exists", () => {
    const { text } = csvToReceiptText("item,qty,price\nCoffee,2,3.50\nBagel,1,2.00");
    const r = parseReceiptText(text, at);
    expect(r.total.value).toBe(900);
    expect(r.items.map((i) => [i.description, i.qty, i.amount])).toEqual([["Coffee", 2, 700], ["Bagel", 1, 200]]);
  });
  it("F10: CSV amount stays a line total", () => {
    const { text } = csvToReceiptText("item,qty,amount\nCoffee,2,3.50\nBagel,1,2.00");
    expect(parseReceiptText(text, at).total.value).toBe(550);
  });

  it("F11: short keywords match whole words only", () => {
    expect(guessCategory("Barnes & Noble", ["Book 12.00"]).id).toBe("other");
    expect(guessCategory("Business Centre Printing", []).id).toBe("other");
    expect(guessCategory("Public Bank", []).id).toBe("other");
    expect(guessCategory("Giant", ["Barley 2.00"]).id).toBe("other");
    expect(guessCategory("The Bar", []).id).toBe("dining");
    expect(guessCategory("City Bus", []).id).toBe("transport");
    expect(guessCategory("Starbucks", []).id).toBe("dining");
    expect(guessCategory("Cold Storage", []).id).toBe("groceries");
  });

  it("R1: a total line is skipped only for Total GST / Total Excl, not for Inc, with, w/ or (GST 9%) wordings", () => {
    const total = (line: string) => parseReceiptText(`Shop\n14/03/2026\nItem A 20.00\nDiscount -5.00\n${line}`, at).total;
    for (const [line, cents] of [
      ["Total Inc GST 15.00", 1500],
      ["Total with GST 15.00", 1500],
      ["Total w/ GST 15.00", 1500],
      ["TOTAL (GST 9%) 15.00", 1500],
      ["Total Before Rounding 15.00", 1500],
      ["Total Incl GST 15.00", 1500],
    ] as const) {
      expect(total(line), line).toMatchObject({ value: cents });
      expect(total(line).how, line).not.toMatch(/Largest/);
    }
    const skipped = parseReceiptText("Shop\nItem 10.00\nTotal 10.90\nTotal GST 0.90\nTotal Excl GST 10.00\nTotal Tax 0.90\nTotal Before GST 10.00\nTotal Service Charge 1.00", at);
    expect(skipped.total.value).toBe(1090);
  });

  it("R2: a quantity before a three-digit price is not merged into thousands", () => {
    for (const [line, cents] of [["Steak 1 120.00", 12000], ["Wine 2 150.00", 15000], ["Table 12 Pax 3 250.00", 25000], ["Beer 3 100.00", 10000]] as const)
      expect(findAmounts(line).map((a) => a.cents), line).toEqual([cents]);
    const r = parseReceiptText("Wolfgang Steakhouse\n05/03/2026\nWagyu Steak 1 120.00\nWine 2 150.00\nSubtotal 270.00\nTotal 270.00", at);
    expect(r.items.map((i) => i.amount)).toEqual([12000, 15000]);
    expect(r.warnings.join(" ")).not.toMatch(/do not add up/);
  });
  it("R2: space thousands still merge with a currency symbol or on a total or payment line", () => {
    expect(findAmounts("Total 1 234.56").map((a) => a.cents)).toEqual([123456]);
    expect(findAmounts("Visa 1 234.56").map((a) => a.cents)).toEqual([123456]);
    expect(findAmounts("Subtotal 1 234.56").map((a) => a.cents)).toEqual([123456]);
    expect(findAmounts("TV S$1 299.00").map((a) => a.cents)).toEqual([129900]);
    expect(findAmounts("Discount -$1 299.00").map((a) => a.cents)).toEqual([-129900]);
  });

  it("R5: Singapore and bubble tea keywords are Dining", () => {
    for (const m of ["Tealive", "Barbecue Nation", "Bubble Tea House"]) expect(guessCategory(m, []).id, m).toBe("dining");
  });

  it("R6: a dot leader before a dd.mm.yy date is not an amount or an item", () => {
    expect(findAmounts("Date.....14.03.26")).toEqual([]);
    expect(findAmounts("Ref 12.05.24")).toEqual([]);
    expect(findAmounts("Coffee 14.50").map((a) => a.cents)).toEqual([1450]);
    const r = parseReceiptText("Shop\nDate.....14.03.26\nCoffee 4.50\nTotal 4.50", at);
    expect(r.items.map((i) => i.description)).toEqual(["Coffee"]);
    expect(r.warnings.join(" ")).not.toMatch(/do not add up/);
    expect(parseReceiptText("Shop\nDate 12.50\nCoffee 4.50\nTotal 4.50", at).items.map((i) => i.description)).toEqual(["Coffee"]);
  });

  it("F14: loose money input rejects 3-digit fractions and exponents", () => {
    expect(parseAmount("12.345")).toBeNull();
    expect(parseAmount("0.125")).toBeNull();
    expect(parseAmount("1e3")).toBeNull();
    expect(parseAmount("1,234")).toBe(123400);
    expect(parseAmount("1,234,567")).toBe(123456700);
    expect(parseAmount("1.234.567")).toBe(123456700);
    expect(parseAmount("1,234.5")).toBe(123450);
    expect(parseAmount("12.5")).toBe(1250);
  });
});
