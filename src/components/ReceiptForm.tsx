import { useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_BY_ID } from "../lib/categories";
import { draftToTransaction, reconcile, type Draft } from "../lib/draft";
import { uid } from "../lib/ids";
import { formatMoney, toDecimal } from "../lib/money";
import type { ParsedReceipt } from "../lib/parser";
import type { CategoryId, CurrencyCode, Transaction } from "../types";

export function Confidence({ value, label }: { value: number; label: string }) {
  const level = value >= 0.85 ? "high" : value >= 0.6 ? "medium" : "low";
  const text = { high: "High", medium: "Check", low: "Low" }[level];
  return (
    <span className={`conf conf-${level}`} title={`${label} confidence ${Math.round(value * 100)}%`}>
      <span className="conf-dot" aria-hidden="true" />
      {text} {Math.round(value * 100)}%
    </span>
  );
}

export interface ReviewMeta {
  parsed: ParsedReceipt | null;
  notes: string[];
  ocrConfidence: number | null;
}

interface Props {
  initial: Draft;
  meta?: ReviewMeta;
  currency: CurrencyCode;
  saveLabel?: string;
  onSave: (t: Transaction) => void;
  onCancel: () => void;
}

export function ReceiptForm({ initial, meta, currency, saveLabel = "Save to ledger", onSave, onCancel }: Props) {
  const [d, setD] = useState<Draft>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const parsed = meta?.parsed ?? null;
  const rec = useMemo(() => reconcile(d), [d]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }));
  const setItem = (id: string, patch: Partial<Draft["items"][number]>) =>
    setD((prev) => ({ ...prev, items: prev.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = draftToTransaction(d);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors([]);
    onSave(r.transaction);
  };

  const allWarnings = [...(meta?.notes ?? []), ...(parsed?.warnings ?? [])];

  return (
    <form className="receipt-form" onSubmit={submit} noValidate>
      {(parsed || allWarnings.length > 0) && (
        <div className="review-banner">
          {parsed && (
            <p className="review-score">
              <strong>Extraction quality</strong> <Confidence value={parsed.confidence} label="Overall" />
              {meta?.ocrConfidence != null && <span className="muted"> · OCR engine confidence {Math.round(meta.ocrConfidence * 100)}%</span>}
            </p>
          )}
          {allWarnings.length > 0 && (
            <ul className="warnings" aria-label="Extraction warnings">
              {allWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid-2">
        <div className="field">
          <label htmlFor="f-merchant">Merchant</label>
          <input id="f-merchant" value={d.merchant} onChange={(e) => set("merchant", e.target.value)} autoComplete="off" />
          {parsed && <FieldHint value={parsed.merchant.confidence} how={parsed.merchant.how} label="Merchant" />}
        </div>
        <div className="field">
          <label htmlFor="f-date">Date</label>
          <input id="f-date" type="date" value={d.date} onChange={(e) => set("date", e.target.value)} />
          {parsed && <FieldHint value={parsed.date.confidence} how={parsed.date.how} label="Date" />}
        </div>
        <div className="field">
          <label htmlFor="f-total">Total</label>
          <input id="f-total" inputMode="decimal" className="mono" value={d.total} onChange={(e) => set("total", e.target.value)} placeholder="0.00" />
          {parsed && <FieldHint value={parsed.total.confidence} how={parsed.total.how} label="Total" />}
        </div>
        <div className="field">
          <label htmlFor="f-tax">Tax</label>
          <input id="f-tax" inputMode="decimal" className="mono" value={d.tax} onChange={(e) => set("tax", e.target.value)} placeholder="0.00" />
        </div>
        <div className="field span-2">
          <label htmlFor="f-category">Category</label>
          <select
            id="f-category"
            value={d.category}
            onChange={(e) => {
              setCategoryTouched(true);
              set("category", e.target.value as CategoryId);
            }}
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {parsed && !categoryTouched && d.category === parsed.category.id && <FieldHint value={parsed.category.confidence} how={parsed.category.reason} label="Category" />}
          {categoryTouched && <span className="hint">Chosen by you: {CATEGORY_BY_ID[d.category].label}</span>}
        </div>
      </div>

      <fieldset className="items">
        <legend>Line items</legend>
        {d.items.length === 0 && <p className="muted">No line items. Add some, or save with just the total.</p>}
        {d.items.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th className="n">Qty</th>
                <th className="n">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.items.map((it, idx) => (
                <tr key={it.id}>
                  <td>
                    <input aria-label={`Item ${idx + 1} description`} value={it.description} onChange={(e) => setItem(it.id, { description: e.target.value })} />
                  </td>
                  <td className="n">
                    <input aria-label={`Item ${idx + 1} qty`} className="mono qty" inputMode="numeric" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} />
                  </td>
                  <td className="n">
                    <input aria-label={`Item ${idx + 1} amount`} className="mono" inputMode="decimal" value={it.amount} onChange={(e) => setItem(it.id, { amount: e.target.value })} />
                  </td>
                  <td>
                    <button type="button" className="btn ghost" aria-label={`Remove item ${idx + 1}`} onClick={() => setD((p) => ({ ...p, items: p.items.filter((x) => x.id !== it.id) }))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="items-foot">
          <button type="button" className="btn small" onClick={() => setD((p) => ({ ...p, items: [...p.items, { id: uid(), description: "", qty: "1", amount: "" }] }))}>
            + Add line item
          </button>
          {rec && (
            <p className={`reconcile ${Math.abs(rec.diff) <= 2 ? "ok" : "off"}`} role="status">
              {Math.abs(rec.diff) <= 2 ? (
                <>Items {formatMoney(rec.itemsSum, currency)} + tax {formatMoney(rec.tax, currency)} match the total.</>
              ) : (
                <>
                  Items {formatMoney(rec.itemsSum, currency)} + tax {formatMoney(rec.tax, currency)} differ from the total by {formatMoney(Math.abs(rec.diff), currency)}.{" "}
                  <button type="button" className="link" onClick={() => set("total", toDecimal(rec.itemsSum + rec.tax))}>
                    Set total to items + tax
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor="f-notes">Notes</label>
        <input id="f-notes" value={d.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" />
      </div>

      {errors.length > 0 && (
        <ul className="errors" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="form-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary">
          {saveLabel}
        </button>
      </div>
    </form>
  );
}

function FieldHint({ value, how, label }: { value: number; how: string; label: string }) {
  return (
    <span className="hint">
      <Confidence value={value} label={label} /> {how}
    </span>
  );
}
