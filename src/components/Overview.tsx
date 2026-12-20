import { useMemo } from "react";
import { CATEGORY_BY_ID } from "../lib/categories";
import { formatMoney } from "../lib/money";
import { anomaliesForMonth, filterByMonth, monthLabel, monthlyTrend, summarizeMonth } from "../lib/stats";
import type { AppData, MonthFilter } from "../types";
import { Donut, Meter, TrendBars, statusLabel } from "./Charts";

interface Props {
  data: AppData;
  month: MonthFilter;
  today: string;
  onEdit: (id: string) => void;
  onScan: () => void;
  onLoadSample: () => void;
  onSettings: () => void;
}

export function Overview({ data, month, today, onEdit, onScan, onLoadSample, onSettings }: Props) {
  const { settings, transactions } = data;
  const cur = settings.currency;
  const summary = useMemo(() => summarizeMonth(transactions, settings, month, today), [transactions, settings, month, today]);
  const anomalies = useMemo(() => anomaliesForMonth(transactions, settings, month), [transactions, settings, month]);
  const monthTx = useMemo(() => filterByMonth(transactions, month), [transactions, month]);
  const byId = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const trend = useMemo(() => monthlyTrend(transactions, month === "all" ? today.slice(0, 7) : month, 6), [transactions, month, today]);

  if (transactions.length === 0) {
    return (
      <section className="empty card" aria-labelledby="empty-h">
        <h2 id="empty-h">Your ledger is empty</h2>
        <p>Scan a receipt to extract the merchant, date, total and line items, then review and save it. Or load a small demo ledger to look around.</p>
        <div className="row">
          <button className="btn primary" onClick={onScan}>
            Scan a receipt
          </button>
          <button className="btn" onClick={onLoadSample}>
            Load sample data
          </button>
        </div>
      </section>
    );
  }

  const categoryAlerts = summary.categories.filter((c) => c.status === "warn" || c.status === "over");
  const hasAlerts = summary.status === "warn" || summary.status === "over" || categoryAlerts.length > 0;
  const paceOver = summary.projected !== null && summary.budget > 0 && summary.projected > summary.budget && summary.status !== "over";
  const donutStats = [...summary.categories].sort((a, b) => b.spent - a.spent);

  return (
    <div className="overview">
      <section className="card hero" aria-labelledby="hero-h">
        <div className="hero-top">
          <div>
            <h2 id="hero-h">{monthLabel(month)}</h2>
            <p className="big-number" data-testid="month-spent">
              {formatMoney(summary.spent, cur)}
            </p>
            <p className="muted">
              {summary.count} receipt{summary.count === 1 ? "" : "s"}
              {summary.budget > 0 ? ` · budget ${formatMoney(summary.budget, cur)}` : " · no budget set"}
            </p>
          </div>
          <div className={`stamp stamp-${summary.status}`} data-testid="budget-status" role="status">
            {statusLabel(summary.status)}
          </div>
        </div>
        {summary.budget > 0 ? (
          <>
            <Meter ratio={summary.ratio} status={summary.status} label="Monthly budget used" />
            <div className="meter-legend">
              <span>
                <strong>{Math.round(summary.ratio * 100)}%</strong> used
              </span>
              <span>{summary.remaining >= 0 ? `${formatMoney(summary.remaining, cur)} left` : `${formatMoney(-summary.remaining, cur)} over`}</span>
            </div>
          </>
        ) : (
          <p className="muted">
            Set a monthly budget in{" "}
            <button className="link" onClick={onSettings}>
              Budgets &amp; data
            </button>{" "}
            to see usage and alerts.
          </p>
        )}
        {summary.projected !== null && summary.daysIntoMonth !== null && summary.daysInMonth !== null && (
          <p className={`pace ${paceOver ? "off" : ""}`}>
            At the current pace (day {summary.daysIntoMonth} of {summary.daysInMonth}) this month ends near <strong>{formatMoney(summary.projected, cur)}</strong>
            {paceOver ? ", above your budget." : "."}
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="cat-h">
        <h2 id="cat-h">Spend by category</h2>
        <div className="cat-layout">
          <Donut stats={donutStats} currency={cur} />
          <ul className="cat-list">
            {donutStats
              .filter((c) => c.spent > 0 || c.budget > 0)
              .map((c) => (
                <li key={c.id} data-testid={`cat-${c.id}`}>
                  <div className="cat-row">
                    <span className="swatch" style={{ background: c.color }} aria-hidden="true" />
                    <span className="cat-name">{c.label}</span>
                    <span className="mono">{formatMoney(c.spent, cur)}</span>
                  </div>
                  {c.budget > 0 && (
                    <div className="cat-budget">
                      <Meter ratio={c.ratio} status={c.status} label={`${c.label} budget used`} />
                      <span className={`cat-pct pct-${c.status}`}>
                        {Math.round(c.ratio * 100)}% of {formatMoney(c.budget, cur)}
                      </span>
                    </div>
                  )}
                </li>
              ))}
          </ul>
        </div>
      </section>

      <section className="card" aria-labelledby="alerts-h">
        <h2 id="alerts-h">Alerts &amp; anomalies</h2>
        {!hasAlerts && anomalies.length === 0 && <p className="muted">Nothing unusual this month. Spending is inside the budget and no purchase stands out.</p>}
        <ul className="alerts">
          {summary.status === "over" && <li className="alert high">Total spending is {formatMoney(-summary.remaining, cur)} over the monthly budget.</li>}
          {summary.status === "warn" && <li className="alert warn">{Math.round(summary.ratio * 100)}% of the monthly budget is used; {formatMoney(summary.remaining, cur)} left.</li>}
          {categoryAlerts.map((c) => (
            <li key={c.id} className={`alert ${c.status === "over" ? "high" : "warn"}`}>
              {c.label}: {Math.round(c.ratio * 100)}% of its {formatMoney(c.budget, cur)} budget{c.status === "over" ? " (over)" : ""}.
            </li>
          ))}
          {anomalies.map((a, i) => {
            const t = byId.get(a.txId);
            if (!t) return null;
            return (
              <li key={`${a.txId}-${a.kind}-${i}`} className={`alert ${a.severity}`}>
                <span>
                  <strong>
                    {t.merchant} · {formatMoney(t.total, cur)}
                  </strong>{" "}
                  {a.message}
                </span>
                <button className="link" onClick={() => onEdit(t.id)}>
                  Review
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card" aria-labelledby="trend-h">
        <h2 id="trend-h">Six-month trend</h2>
        <TrendBars points={trend} current={month === "all" ? today.slice(0, 7) : month} currency={cur} />
      </section>

      <section className="card wide" aria-labelledby="recent-h">
        <h2 id="recent-h">Latest receipts</h2>
        {monthTx.length === 0 ? (
          <p className="muted">No receipts in {monthLabel(month)}.</p>
        ) : (
          <table className="ledger-table compact">
            <tbody>
              {[...monthTx]
                .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
                .slice(0, 6)
                .map((t) => (
                  <tr key={t.id}>
                    <td className="mono">{t.date}</td>
                    <td>{t.merchant}</td>
                    <td>
                      <span className="swatch" style={{ background: CATEGORY_BY_ID[t.category].color }} aria-hidden="true" /> {CATEGORY_BY_ID[t.category].label}
                    </td>
                    <td className="n mono">{formatMoney(t.total, cur)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
