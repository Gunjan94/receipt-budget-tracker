import type { CurrencyCode } from "../types";
import { formatMoney } from "../lib/money";
import { monthLabel, type BudgetStatus, type CategoryStat, type TrendPoint } from "../lib/stats";

/** Donut built from stroke-dasharray circles. No chart library, no external calls. */
export function Donut({ stats, currency }: { stats: CategoryStat[]; currency: CurrencyCode }) {
  const parts = stats.filter((s) => s.spent > 0);
  const total = parts.reduce((a, s) => a + s.spent, 0);
  let offset = 25; // start at 12 o'clock
  return (
    <svg className="donut" viewBox="0 0 42 42" role="img" aria-label={`Spend by category, total ${formatMoney(total, currency)}`}>
      <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--rule)" strokeWidth="6" opacity="0.5" />
      {total > 0 &&
        parts.map((s) => {
          const pct = (s.spent / total) * 100;
          const el = (
            <circle
              key={s.id}
              cx="21"
              cy="21"
              r="15.9155"
              fill="none"
              stroke={s.color}
              strokeWidth="6"
              strokeDasharray={`${Math.max(pct - 0.4, 0.1)} ${100 - Math.max(pct - 0.4, 0.1)}`}
              strokeDashoffset={offset}
            >
              <title>{`${s.label}: ${formatMoney(s.spent, currency)} (${Math.round(pct)}%)`}</title>
            </circle>
          );
          offset -= pct;
          return el;
        })}
      <text x="21" y="20" textAnchor="middle" className="donut-label">
        Spent
      </text>
      <text x="21" y="26" textAnchor="middle" className="donut-value">
        {formatMoney(total, currency)}
      </text>
    </svg>
  );
}

export function statusLabel(s: BudgetStatus): string {
  return { none: "No budget", ok: "On track", warn: "Approaching limit", over: "Over budget" }[s];
}

/** A horizontal meter: filled to spent/budget (capped), with an 80% tick and an overflow cap when over. */
export function Meter({ ratio, status, label }: { ratio: number; status: BudgetStatus; label: string }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  return (
    <div className={`meter meter-${status}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <div className="meter-fill" style={{ width: `${pct}%` }} />
      <div className="meter-tick" style={{ left: "80%" }} aria-hidden="true" />
      {status === "over" && <div className="meter-over" aria-hidden="true" />}
    </div>
  );
}

export function TrendBars({ points, current, currency }: { points: TrendPoint[]; current: string; currency: CurrencyCode }) {
  const max = Math.max(1, ...points.map((p) => p.spent));
  const w = 300;
  const h = 120;
  const bw = w / points.length;
  return (
    <svg className="trend" viewBox={`0 0 ${w} ${h + 22}`} role="img" aria-label="Spend over the last six months">
      <line x1="0" y1={h} x2={w} y2={h} stroke="var(--ink)" strokeWidth="1" />
      {points.map((p, i) => {
        const bh = Math.round((p.spent / max) * (h - 18));
        const x = i * bw + bw * 0.18;
        const isCurrent = p.month === current;
        return (
          <g key={p.month}>
            <rect x={x} y={h - bh} width={bw * 0.64} height={bh} rx="2" fill={isCurrent ? "var(--terracotta)" : "var(--amber)"} opacity={isCurrent ? 1 : 0.75}>
              <title>{`${monthLabel(p.month)}: ${formatMoney(p.spent, currency)}`}</title>
            </rect>
            <text x={x + (bw * 0.64) / 2} y={h + 14} textAnchor="middle" className="trend-label">
              {monthLabel(p.month).slice(0, 3)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
