import type { MonthFilter, Settings, Transaction } from "../types";
import { CATEGORY_BY_ID } from "./categories";
import { todayIso } from "./ids";
import { formatMoney, toDecimal } from "./money";
import { anomaliesForMonth, monthLabel, summarizeMonth, filterByMonth, monthlyTrend, type Anomaly } from "./stats";

/** Neutralise spreadsheet formula injection: text cells starting with = + - @ get a leading apostrophe. */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = ["date", "merchant", "category", "total", "tax", "currency", "items", "source", "notes", "id"];

export function transactionsToCsv(txns: Transaction[], settings: Settings): string {
  const rows = [...txns]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .map((t) =>
      [
        t.date,
        csvCell(t.merchant),
        CATEGORY_BY_ID[t.category].label,
        toDecimal(t.total),
        toDecimal(t.tax),
        settings.currency,
        csvCell(t.items.map((i) => `${i.qty > 1 ? `${i.qty} x ` : ""}${i.description}: ${toDecimal(i.amount)}`).join("; ")),
        t.source,
        csvCell(t.notes),
        csvCell(t.id),
      ].join(","),
    );
  return [CSV_HEADER.join(","), ...rows].join("\r\n") + "\r\n";
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

function barChartSvg(rows: { label: string; value: number; color: string }[], currency: Settings["currency"]): string {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const rowH = 26;
  const height = rows.length * rowH + 4;
  const bars = rows
    .map((r, i) => {
      const w = Math.round((r.value / max) * 300);
      const y = i * rowH + 2;
      return `<text x="0" y="${y + 15}" font-size="12" fill="#2d2018">${escapeHtml(r.label)}</text><rect x="110" y="${y + 3}" width="${w}" height="14" rx="3" fill="${r.color}"/><text x="${116 + w}" y="${y + 15}" font-size="12" fill="#6b5646">${escapeHtml(formatMoney(r.value, currency))}</text>`;
    })
    .join("");
  return `<svg role="img" aria-label="Spend by category" viewBox="0 0 560 ${height}" width="100%" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
}

export interface ReportInput {
  transactions: Transaction[];
  settings: Settings;
  month: MonthFilter;
  generatedAt?: string;
}

/** Standalone HTML report: inline CSS and SVG, no scripts, no external requests. */
export function buildReportHtml({ transactions, settings, month, generatedAt = new Date().toISOString() }: ReportInput): string {
  const cur = settings.currency;
  const txns = filterByMonth(transactions, month).sort((a, b) => a.date.localeCompare(b.date));
  const generatedOn = todayIso(new Date(generatedAt)); // local date, not the UTC date in the ISO string
  const summary = summarizeMonth(transactions, settings, month, generatedOn);
  const anomalies: Anomaly[] = anomaliesForMonth(transactions, settings, month);
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const statusText = { none: "No budget set", ok: "Within budget", warn: "Approaching budget", over: "Over budget" }[summary.status];
  const catRows = summary.categories.filter((c) => c.spent !== 0 || c.budget > 0);
  const chart = barChartSvg(
    catRows.filter((c) => c.spent > 0).map((c) => ({ label: c.label, value: c.spent, color: c.color })),
    cur,
  );
  const trend = month === "all" ? [] : monthlyTrend(transactions, month, 6);

  const catTable = catRows
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.label)}</td><td class="n">${escapeHtml(formatMoney(c.spent, cur))}</td><td class="n">${c.budget > 0 ? escapeHtml(formatMoney(c.budget, cur)) : "–"}</td><td class="n">${c.budget > 0 ? `${Math.round(c.ratio * 100)}%` : "–"}</td><td>${c.status === "over" ? "Over" : c.status === "warn" ? "Approaching" : c.status === "ok" ? "OK" : ""}</td></tr>`,
    )
    .join("");
  const anomalyList = anomalies.length
    ? anomalies
        .map((a) => {
          const t = byId.get(a.txId);
          return `<li class="${a.severity}"><strong>${escapeHtml(t ? `${t.merchant} (${t.date}, ${formatMoney(t.total, cur)})` : a.txId)}</strong> ${escapeHtml(a.message)}</li>`;
        })
        .join("")
    : "<li>No anomalies flagged.</li>";
  const txRows = txns
    .map(
      (t) =>
        `<tr><td>${escapeHtml(t.date)}</td><td>${escapeHtml(t.merchant)}</td><td>${escapeHtml(CATEGORY_BY_ID[t.category].label)}</td><td class="n">${escapeHtml(formatMoney(t.total, cur))}</td><td>${escapeHtml(t.items.map((i) => i.description).join(", "))}</td></tr>`,
    )
    .join("");
  const trendRows = trend.map((p) => `<tr><td>${escapeHtml(monthLabel(p.month))}</td><td class="n">${escapeHtml(formatMoney(p.spent, cur))}</td></tr>`).join("");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Receipt Ledger report – ${escapeHtml(monthLabel(month))}</title>
<style>
body{font:15px/1.5 Georgia,'Iowan Old Style',serif;background:#f7f0e1;color:#2d2018;margin:0;padding:32px}
main{max-width:860px;margin:0 auto;background:#fffaf0;border:1px solid #d9c9a8;padding:32px 40px;box-shadow:0 2px 0 #d9c9a8}
h1{margin:0;font-size:30px;color:#8f3d1f} h2{margin:28px 0 8px;font-size:18px;border-bottom:2px double #d9c9a8;padding-bottom:4px}
.meta{color:#6b5646;font-size:13px}.big{font:700 34px ui-monospace,Menlo,monospace;color:#b8532e}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e6d9bb}
th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#6b5646}.n{text-align:right;font-family:ui-monospace,Menlo,monospace}
ul{padding-left:20px}li.high{color:#a4262c}li.warn{color:#8f3d1f}
.pill{display:inline-block;padding:2px 10px;border-radius:99px;background:#f6e0a8;font-size:13px}
@media print{body{background:#fff;padding:0}main{border:0;box-shadow:none}}
</style></head><body><main>
<h1>Receipt Ledger</h1>
<p class="meta">${escapeHtml(monthLabel(month))} · generated ${escapeHtml(generatedOn)} · currency ${escapeHtml(cur)}</p>
<h2>Summary</h2>
<p class="big">${escapeHtml(formatMoney(summary.spent, cur))}</p>
<p><span class="pill">${escapeHtml(statusText)}</span> ${summary.budget > 0 ? `of ${escapeHtml(formatMoney(summary.budget, cur))} budget (${Math.round(summary.ratio * 100)}%), ${escapeHtml(formatMoney(summary.remaining, cur))} remaining` : ""} · ${summary.count} receipt${summary.count === 1 ? "" : "s"}</p>
<h2>Spend by category</h2>
${chart}
<table><thead><tr><th>Category</th><th class="n">Spent</th><th class="n">Budget</th><th class="n">Used</th><th>Status</th></tr></thead><tbody>${catTable}</tbody></table>
${trend.length ? `<h2>Last six months</h2><table><thead><tr><th>Month</th><th class="n">Spent</th></tr></thead><tbody>${trendRows}</tbody></table>` : ""}
<h2>Anomalies</h2><ul>${anomalyList}</ul>
<h2>Transactions</h2>
<table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th class="n">Total</th><th>Items</th></tr></thead><tbody>${txRows || '<tr><td colspan="5">No transactions.</td></tr>'}</tbody></table>
<p class="meta">Generated locally by Receipt Ledger. Figures come from the receipts you saved; OCR-derived values were reviewed by you before saving.</p>
</main></body></html>`;
}
