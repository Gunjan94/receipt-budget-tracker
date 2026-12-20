import { useEffect, useRef, useState } from "react";
import { CATEGORIES } from "../lib/categories";
import { parseAmount, toDecimal } from "../lib/money";
import { CURRENCIES, type AppData, type CurrencyCode, type DateOrder, type Settings } from "../types";

function MoneyInput({ label, value, onCommit }: { label: string; value: number; onCommit: (cents: number) => void }) {
  const [text, setText] = useState(value ? toDecimal(value) : "");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText((prev) => ((parseAmount(prev) ?? 0) === value ? prev : value ? toDecimal(value) : ""));
  }, [value]);
  return (
    <div className="field">
      <label>
        {label}
        <input
          className="mono"
          inputMode="decimal"
          value={text}
          aria-invalid={bad}
          placeholder="0.00"
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            if (v.trim() === "") {
              setBad(false);
              onCommit(0);
              return;
            }
            const c = parseAmount(v);
            setBad(c === null || c < 0);
            if (c !== null && c >= 0) onCommit(c);
          }}
        />
      </label>
      {bad && <span className="hint err">Enter a positive amount.</span>}
    </div>
  );
}

interface Props {
  data: AppData;
  onSettings: (s: Settings) => void;
  onLoadSample: () => void;
  onImport: (text: string) => void;
  onExportJson: () => void;
  onClear: () => void;
}

export function SettingsView({ data, onSettings, onLoadSample, onImport, onExportJson, onClear }: Props) {
  const s = data.settings;
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const catSum = CATEGORIES.reduce((a, c) => a + (s.categoryBudgets[c.id] ?? 0), 0);

  return (
    <section aria-labelledby="set-h" className="settings">
      <div className="section-head">
        <h2 id="set-h">Budgets &amp; data</h2>
      </div>

      <div className="settings-grid">
        <div className="card">
          <h3>Monthly budget</h3>
          <MoneyInput label="Total monthly budget" value={s.monthlyBudget} onCommit={(c) => onSettings({ ...s, monthlyBudget: c })} />
          <div className="grid-2">
            <div className="field">
              <label htmlFor="currency">Currency</label>
              <select id="currency" value={s.currency} onChange={(e) => onSettings({ ...s, currency: e.target.value as CurrencyCode })}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="date-order">Ambiguous dates (03/04/2026)</label>
              <select id="date-order" value={s.dateOrder} onChange={(e) => onSettings({ ...s, dateOrder: e.target.value as DateOrder })}>
                <option value="DMY">Day first (3 April)</option>
                <option value="MDY">Month first (4 March)</option>
              </select>
            </div>
          </div>
          <p className="muted small-print">Currency only changes how amounts are displayed. No conversion is done.</p>
        </div>

        <div className="card">
          <h3>Category budgets</h3>
          <p className="muted small-print">Optional. Leave blank for no limit. Categories reaching 80% show an alert; over 100% is flagged.</p>
          <div className="cat-budget-grid">
            {CATEGORIES.map((c) => (
              <MoneyInput key={c.id} label={`${c.label} budget`} value={s.categoryBudgets[c.id] ?? 0} onCommit={(cents) => onSettings({ ...s, categoryBudgets: { ...s.categoryBudgets, [c.id]: cents } })} />
            ))}
          </div>
          {s.monthlyBudget > 0 && catSum > s.monthlyBudget && <p className="hint err">Category budgets add up to more than the total monthly budget.</p>}
        </div>

        <div className="card">
          <h3>Data on this device</h3>
          <p className="muted">
            {data.transactions.length} receipt{data.transactions.length === 1 ? "" : "s"} stored in this browser's localStorage. Save a JSON file to back up or move it.
          </p>
          <div className="row wrap">
            <button className="btn" onClick={onExportJson}>
              Save data as JSON
            </button>
            <button className="btn" onClick={() => fileRef.current?.click()}>
              Load data from JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              aria-label="Load JSON file"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) onImport(await f.text());
                e.target.value = "";
              }}
            />
          </div>
          <hr />
          <div className="row wrap">
            <button className="btn" onClick={onLoadSample}>
              Load sample data
            </button>
            {confirmClear ? (
              <>
                <button
                  className="btn danger"
                  onClick={() => {
                    onClear();
                    setConfirmClear(false);
                  }}
                >
                  Yes, delete all receipts
                </button>
                <button className="btn ghost" onClick={() => setConfirmClear(false)}>
                  Keep them
                </button>
              </>
            ) : (
              <button className="btn ghost" onClick={() => setConfirmClear(true)}>
                Clear all data
              </button>
            )}
          </div>
          <p className="muted small-print">Loading sample data or a JSON file replaces what is stored now.</p>
        </div>
      </div>
    </section>
  );
}
