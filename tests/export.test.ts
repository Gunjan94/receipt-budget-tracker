import { describe, expect, it } from "vitest";
import { buildReportHtml, csvCell, escapeHtml, transactionsToCsv, CSV_HEADER } from "../src/lib/exporters";
import { parseCsv } from "../src/lib/csvReceipt";
import { buildSampleTransactions } from "../src/lib/sample";
import { defaultSettings } from "../src/lib/storage";
import { classifyFile } from "../src/lib/extract";
import type { Transaction } from "../src/types";

const settings = defaultSettings();
const sample = buildSampleTransactions("2026-06");

describe("CSV export", () => {
  it("writes a header and one row per transaction with decimal amounts", () => {
    const rows = parseCsv(transactionsToCsv(sample, settings));
    expect(rows[0]).toEqual(CSV_HEADER);
    expect(rows).toHaveLength(sample.length + 1);
    const headphones = rows.find((r) => r[1].startsWith("Pixel"))!;
    expect(headphones[3]).toBe("420.12"); // 389.00 + 8% tax
    expect(headphones[4]).toBe("31.12");
    expect(headphones[5]).toBe("USD");
    expect(headphones[2]).toBe("Shopping");
    expect(headphones[6]).toBe("Noise-cancelling headphones: 389.00");
  });
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('He said "hi", ok')).toBe('"He said ""hi"", ok"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
  it("neutralises spreadsheet formulas in text cells", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-5)).toBe("-5");
  });
  it("round-trips a nasty merchant name", () => {
    const t: Transaction = { ...sample[0], merchant: '=Evil, "Corp"', notes: "line1\nline2" };
    const rows = parseCsv(transactionsToCsv([t], settings));
    expect(rows[1][1]).toBe(`'=Evil, "Corp"`);
    expect(rows[1][8]).toBe("line1\nline2");
  });
  it("sorts by date", () => {
    const dates = parseCsv(transactionsToCsv(sample, settings)).slice(1).map((r) => r[0]);
    expect([...dates].sort()).toEqual(dates);
  });
});

describe("HTML report", () => {
  const html = buildReportHtml({ transactions: sample, settings, month: "2026-06", generatedAt: "2026-06-20T10:00:00Z" });

  it("is a standalone document with no scripts or external requests", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/(src|href)=["']https?:/i);
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
  });
  it("contains the month summary, categories, anomalies and transactions", () => {
    expect(html).toContain("June 2026");
    expect(html).toContain("Spend by category");
    expect(html).toContain("Pixel &amp; Pine Electronics");
    expect(html).toContain("Anomalies");
    expect(html).toMatch(/Possible duplicate/);
    expect(html).toMatch(/of \$1,000\.00 budget/);
  });
  it("escapes user text", () => {
    const evil: Transaction = { ...sample[0], merchant: '<img src=x onerror="alert(1)">', notes: "", items: [{ id: "i", description: "<b>bold</b>", qty: 1, amount: 100 }] };
    const out = buildReportHtml({ transactions: [evil], settings, month: "all", generatedAt: "2026-06-20T00:00:00Z" });
    expect(out).not.toContain("<img src=x");
    expect(out).not.toContain("<b>bold</b>");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("handles an empty month", () => {
    const out = buildReportHtml({ transactions: [], settings, month: "2026-01", generatedAt: "2026-06-20T00:00:00Z" });
    expect(out).toContain("No transactions.");
    expect(out).toContain("No anomalies flagged.");
  });
});

describe("file classification", () => {
  it("routes by extension or mime", () => {
    expect(classifyFile("r.JPG", "")).toBe("image");
    expect(classifyFile("r", "image/png")).toBe("image");
    expect(classifyFile("r.pdf", "")).toBe("pdf");
    expect(classifyFile("r.csv", "")).toBe("csv");
    expect(classifyFile("r.txt", "")).toBe("text");
    expect(classifyFile("r.docx", "application/zip")).toBe("unsupported");
  });
});

describe("audit regressions: export", () => {
  it("F9: the id column is guarded like every other text cell", () => {
    const t: Transaction = { ...sample[0], id: "=cmd|' /C calc'!A0" };
    const rows = parseCsv(transactionsToCsv([t], settings));
    expect(rows[1]).toHaveLength(CSV_HEADER.length);
    expect(rows[1][9]).toBe("'=cmd|' /C calc'!A0");
    const odd: Transaction = { ...sample[1], id: 'id,with"quote\nx' };
    const rows2 = parseCsv(transactionsToCsv([odd], settings));
    expect(rows2).toHaveLength(2);
    expect(rows2[1]).toHaveLength(CSV_HEADER.length);
    expect(rows2[1][9]).toBe('id,with"quote\nx');
  });

  it("F13: the report's generated date is the local date", () => {
    const prev = process.env.TZ;
    process.env.TZ = "Asia/Singapore";
    try {
      const generatedAt = new Date(2026, 3, 1, 0, 30).toISOString(); // 2026-04-01 00:30 local
      expect(generatedAt.startsWith("2026-03-31")).toBe(true);
      const html = buildReportHtml({ transactions: sample, settings, month: "2026-06", generatedAt });
      expect(html).toContain("generated 2026-04-01");
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
});
