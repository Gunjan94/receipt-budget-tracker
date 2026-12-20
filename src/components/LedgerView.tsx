import { useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_BY_ID } from "../lib/categories";
import { formatMoney } from "../lib/money";
import { detectAnomalies, filterByMonth, monthLabel, totalSpend } from "../lib/stats";
import type { AppData, CategoryId, MonthFilter } from "../types";

interface Props {
  data: AppData;
  month: MonthFilter;
  onEdit: (id: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onExportCsv: () => void;
  onExportReport: () => void;
}

export function LedgerView({ data, month, onEdit, onAdd, onDelete, onExportCsv, onExportReport }: Props) {
  const cur = data.settings.currency;
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<CategoryId | "all">("all");
  const [confirming, setConfirming] = useState<string | null>(null);

  const flags = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of detectAnomalies(data.transactions, data.settings)) m.set(a.txId, [...(m.get(a.txId) ?? []), a.message]);
    return m;
  }, [data]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return filterByMonth(data.transactions, month)
      .filter((t) => (cat === "all" || t.category === cat) && (!q || t.merchant.toLowerCase().includes(q) || t.items.some((i) => i.description.toLowerCase().includes(q)) || t.notes.toLowerCase().includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [data.transactions, month, query, cat]);

  return (
    <section aria-labelledby="ledger-h">
      <div className="section-head">
        <h2 id="ledger-h">Ledger · {monthLabel(month)}</h2>
        <div className="row">
          <button className="btn" onClick={onAdd}>
            + Add manually
          </button>
          <button className="btn" onClick={onExportCsv} disabled={rows.length === 0 && filterByMonth(data.transactions, month).length === 0}>
            Export CSV
          </button>
          <button className="btn" onClick={onExportReport}>
            Export report (HTML)
          </button>
        </div>
      </div>

      <div className="filters">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Merchant, item or note" />
        </div>
        <div className="field">
          <label htmlFor="cat-filter">Category</label>
          <select id="cat-filter" value={cat} onChange={(e) => setCat(e.target.value as CategoryId | "all")}>
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <p className="filter-total">
          {rows.length} receipt{rows.length === 1 ? "" : "s"} · <strong className="mono">{formatMoney(totalSpend(rows), cur)}</strong>
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="card muted">No receipts match. Change the month or filters, or scan a new receipt.</p>
      ) : (
        <div className="card flush">
          <table className="ledger-table" aria-label="Transactions">
            <thead>
              <tr>
                <th>Date</th>
                <th>Merchant</th>
                <th>Category</th>
                <th className="n">Items</th>
                <th className="n">Total</th>
                <th>Flags</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const f = flags.get(t.id);
                return (
                  <tr key={t.id} data-testid="tx-row">
                    <td className="mono">{t.date}</td>
                    <td>
                      <strong>{t.merchant}</strong>
                      {t.notes && <div className="muted small-print">{t.notes}</div>}
                    </td>
                    <td>
                      <span className="swatch" style={{ background: CATEGORY_BY_ID[t.category].color }} aria-hidden="true" /> {CATEGORY_BY_ID[t.category].label}
                    </td>
                    <td className="n">{t.items.length || "–"}</td>
                    <td className="n mono">{formatMoney(t.total, cur)}</td>
                    <td>{f ? <span className="flag" title={f.join(" ")}>⚑ {f.length}</span> : null}</td>
                    <td className="actions">
                      <button className="btn small" onClick={() => onEdit(t.id)} aria-label={`Edit ${t.merchant} ${t.date}`}>
                        Edit
                      </button>
                      {confirming === t.id ? (
                        <button
                          className="btn small danger"
                          onClick={() => {
                            onDelete(t.id);
                            setConfirming(null);
                          }}
                          aria-label={`Confirm delete ${t.merchant}`}
                        >
                          Confirm
                        </button>
                      ) : (
                        <button className="btn small ghost" onClick={() => setConfirming(t.id)} aria-label={`Delete ${t.merchant} ${t.date}`}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
