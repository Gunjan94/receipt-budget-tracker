import { useCallback, useEffect, useMemo, useState } from "react";
import { LedgerView } from "./components/LedgerView";
import { Modal } from "./components/Modal";
import { Overview } from "./components/Overview";
import { ReceiptForm } from "./components/ReceiptForm";
import { ScanView } from "./components/ScanView";
import { SettingsView } from "./components/SettingsView";
import { draftFromTransaction, emptyDraft, type Draft } from "./lib/draft";
import { downloadText } from "./lib/download";
import { buildReportHtml, transactionsToCsv } from "./lib/exporters";
import { todayIso } from "./lib/ids";
import { buildSampleTransactions } from "./lib/sample";
import { availableMonths, monthKey, monthLabel, shiftMonth } from "./lib/stats";
import { clearData, defaultSettings, loadData, parseDataJson, saveData, serializeData } from "./lib/storage";
import type { AppData, MonthFilter, Settings, Transaction } from "./types";

type Tab = "overview" | "scan" | "ledger" | "settings";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "scan", label: "Scan receipt" },
  { id: "ledger", label: "Ledger" },
  { id: "settings", label: "Budgets & data" },
];

interface Notice {
  kind: "ok" | "warn" | "error";
  text: string;
}

export default function App() {
  const today = useMemo(() => todayIso(), []);
  const [loaded] = useState(loadData);
  const [data, setData] = useState<AppData>(loaded.data);
  const [loadProblem, setLoadProblem] = useState(loaded.problem);
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState<MonthFilter>(today.slice(0, 7));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [editing, setEditing] = useState<{ title: string; draft: Draft } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // No backup copy of unreadable data could be written, so autosave stays off until the user downloads it or confirms.
  const [saveHeld, setSaveHeld] = useState(loaded.backupFailed);

  useEffect(() => {
    // After a failed or partial load, leave the stored original alone until the user changes something.
    if (loaded.problem && data === loaded.data) return;
    if (saveHeld) return;
    setSaveFailed(!saveData(data));
  }, [data, loaded, saveHeld]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const months = useMemo(() => availableMonths(data.transactions, today), [data.transactions, today]);
  const monthOptions = useMemo(() => [...new Set(month === "all" ? months : [...months, month])].sort().reverse(), [months, month]);
  const say = useCallback((kind: Notice["kind"], text: string) => setNotice({ kind, text }), []);

  const upsert = (t: Transaction) => {
    const exists = data.transactions.some((x) => x.id === t.id);
    setData((d) => ({ ...d, transactions: exists ? d.transactions.map((x) => (x.id === t.id ? t : x)) : [...d.transactions, t] }));
    setEditing(null);
    setMonth(monthKey(t.date));
    setTab("ledger");
    say("ok", `${exists ? "Updated" : "Saved"} ${t.merchant} (${t.date}).`);
  };

  const remove = (id: string) => {
    setData((d) => ({ ...d, transactions: d.transactions.filter((t) => t.id !== id) }));
    say("ok", "Receipt deleted.");
  };

  const setSettings = (settings: Settings) => setData((d) => ({ ...d, settings }));

  const loadSample = () => {
    setData((d) => ({ ...d, transactions: buildSampleTransactions(today.slice(0, 7)) }));
    setMonth(today.slice(0, 7));
    say("ok", "Sample data loaded (replaced the stored receipts). Budgets and settings were kept.");
  };

  const importJson = (text: string) => {
    try {
      const { data: imported, skipped } = parseDataJson(text);
      setData(imported);
      say(skipped ? "warn" : "ok", `Loaded ${imported.transactions.length} receipts${skipped ? `; skipped ${skipped} invalid entr${skipped === 1 ? "y" : "ies"}` : ""}.`);
    } catch (e) {
      say("error", e instanceof Error ? e.message : "Could not load that file.");
    }
  };

  const clearAll = () => {
    clearData();
    setData({ version: 1, settings: defaultSettings(), transactions: [] });
    say("ok", "All data cleared.");
  };

  const edit = (id: string) => {
    const t = data.transactions.find((x) => x.id === id);
    if (t) setEditing({ title: `Edit receipt · ${t.merchant}`, draft: draftFromTransaction(t) });
  };

  const stamp = month === "all" ? "all" : month;
  const exportCsv = () => {
    const rows = month === "all" ? data.transactions : data.transactions.filter((t) => monthKey(t.date) === month);
    downloadText(`receipt-ledger-${stamp}.csv`, "text/csv", transactionsToCsv(rows, data.settings));
    say("ok", `Exported ${rows.length} receipts to CSV.`);
  };
  const exportReport = () => {
    downloadText(`receipt-ledger-report-${stamp}.html`, "text/html", buildReportHtml({ transactions: data.transactions, settings: data.settings, month }));
    say("ok", "Report downloaded. Open it in any browser; it needs no network.");
  };
  const downloadOriginal = () => {
    if (loaded.original === null) return;
    downloadText("receipt-ledger-saved-copy.json", "application/json", loaded.original);
    setSaveHeld(false);
    say("ok", saveHeld ? "Saved copy downloaded. Changes are saved in this browser again." : "Saved copy downloaded.");
  };
  const exportJson = () => {
    downloadText(`receipt-ledger-data-${today}.json`, "application/json", serializeData(data));
    say("ok", "Data saved as JSON.");
  };

  return (
    <div className="shell">
      <header className="masthead">
        <div className="brand">
          <svg viewBox="0 0 40 46" width="34" height="40" aria-hidden="true">
            <path d="M3 2h34v38l-4.25-3.4-4.25 3.4-4.25-3.4-4.25 3.4-4.25-3.4-4.25 3.4L3 40z" fill="#fffaf0" stroke="#8f3d1f" strokeWidth="2" strokeLinejoin="round" />
            <path d="M9 12h22M9 19h22M9 26h12" stroke="#b8532e" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="30" cy="27" r="4" fill="#e0a030" />
          </svg>
          <div>
            <h1>Receipt Ledger</h1>
            <p>Snap, check, balance. Runs entirely in your browser.</p>
          </div>
        </div>
        <div className="month-picker" role="group" aria-label="Month filter">
          <button className="btn icon" aria-label="Previous month" disabled={month === "all"} onClick={() => setMonth((m) => shiftMonth(m, -1))}>
            ‹
          </button>
          <label className="sr-only" htmlFor="month">
            Month
          </label>
          <select id="month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="all">All months</option>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <button className="btn icon" aria-label="Next month" disabled={month === "all"} onClick={() => setMonth((m) => shiftMonth(m, 1))}>
            ›
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <div className="notices" aria-live="polite">
        {notice && (
          <div className={`notice notice-${notice.kind}`} role="status">
            {notice.text}
            <button className="btn ghost" aria-label="Dismiss message" onClick={() => setNotice(null)}>
              ✕
            </button>
          </div>
        )}
        {loadProblem && (
          <div className="notice notice-warn" role="alert">
            <span>{loadProblem}</span>
            <span className="row wrap">
              {loaded.original !== null && (
                <button className="btn" onClick={downloadOriginal}>
                  Download the saved copy
                </button>
              )}
              {saveHeld ? (
                <button className="btn" onClick={() => setSaveHeld(false)}>
                  Continue without a backup
                </button>
              ) : (
                <button className="btn ghost" aria-label="Dismiss stored data warning" onClick={() => setLoadProblem(null)}>
                  ✕
                </button>
              )}
            </span>
          </div>
        )}
        {saveFailed && (
          <div className="notice notice-warn" role="alert">
            Could not write to browser storage, so changes will be lost on reload. Save your data as JSON from Budgets &amp; data.
          </div>
        )}
      </div>

      <main>
        {tab === "overview" && <Overview data={data} month={month} today={today} onEdit={edit} onScan={() => setTab("scan")} onLoadSample={loadSample} onSettings={() => setTab("settings")} />}
        {tab === "scan" && <ScanView settings={data.settings} today={today} onSave={upsert} />}
        {tab === "ledger" && (
          <LedgerView
            data={data}
            month={month}
            onEdit={edit}
            onAdd={() => setEditing({ title: "Add receipt", draft: emptyDraft(month === "all" ? today : month === today.slice(0, 7) ? today : `${month}-01`) })}
            onDelete={remove}
            onExportCsv={exportCsv}
            onExportReport={exportReport}
          />
        )}
        {tab === "settings" && <SettingsView data={data} onSettings={setSettings} onLoadSample={loadSample} onImport={importJson} onExportJson={exportJson} onClear={clearAll} />}
      </main>

      <footer className="foot">
        Receipt Ledger · local-only · OCR by Tesseract.js, PDFs by PDF.js · extraction is heuristic, so always check the fields before saving.
      </footer>

      {editing && (
        <Modal title={editing.title} onClose={() => setEditing(null)}>
          <ReceiptForm initial={editing.draft} currency={data.settings.currency} saveLabel="Save changes" onSave={upsert} onCancel={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
}
