import { useCallback, useEffect, useRef, useState } from "react";
import { draftFromParsed, emptyDraft, type Draft } from "../lib/draft";
import { ACCEPT, extractFromFile, type Extraction } from "../lib/extract";
import type { Progress } from "../lib/ocr";
import { parseReceiptText, type ParsedReceipt } from "../lib/parser";
import type { Settings, Transaction, TransactionSource } from "../types";
import { ReceiptForm } from "./ReceiptForm";

interface Review {
  key: number;
  text: string;
  source: TransactionSource;
  previewUrl: string | null;
  notes: string[];
  ocrConfidence: number | null;
  parsed: ParsedReceipt | null;
  draft: Draft;
  fileName: string;
}

interface Props {
  settings: Settings;
  today: string;
  onSave: (t: Transaction) => void;
}

export function ScanView({ settings, today, onSave }: Props) {
  const [busy, setBusy] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [editText, setEditText] = useState("");
  const keyRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const open = useCallback(
    (text: string, ex: Pick<Extraction, "source" | "previewUrl" | "notes" | "ocrConfidence">, fileName: string) => {
      const parsed = parseReceiptText(text, { dateOrder: settings.dateOrder, today });
      if (urlRef.current && urlRef.current !== ex.previewUrl) URL.revokeObjectURL(urlRef.current);
      urlRef.current = ex.previewUrl;
      keyRef.current += 1;
      setEditText(text);
      setReview({ key: keyRef.current, text, source: ex.source, previewUrl: ex.previewUrl, notes: ex.notes, ocrConfidence: ex.ocrConfidence, parsed, draft: draftFromParsed(parsed, ex.source), fileName });
    },
    [settings.dateOrder, today],
  );

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setBusy({ stage: "starting", progress: 0 });
      try {
        const ex = await extractFromFile(file, setBusy);
        open(ex.text, ex, file.name);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not read that file.");
      } finally {
        setBusy(null);
      }
    },
    [open],
  );

  const trySample = async () => {
    setError(null);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}samples/sample-receipt.png`);
      if (!res.ok) throw new Error("Sample receipt not found.");
      const blob = await res.blob();
      await handleFile(new File([blob], "sample-receipt.png", { type: "image/png" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the sample receipt.");
    }
  };

  const reparse = (text: string) => {
    if (!review) return;
    const parsed = parseReceiptText(text, { dateOrder: settings.dateOrder, today });
    keyRef.current += 1;
    setReview({ ...review, key: keyRef.current, text, parsed, draft: draftFromParsed(parsed, review.source) });
  };

  const pct = busy ? Math.round(busy.progress * 100) : 0;

  return (
    <section aria-labelledby="scan-h" className="scan">
      <div className="section-head">
        <h2 id="scan-h">Scan a receipt</h2>
        <p className="muted">Everything is read in this browser. Nothing is uploaded.</p>
      </div>

      {!review && (
        <div className="scan-intake">
          <label
            className={`dropzone ${dragging ? "drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
          >
            <span className="dz-icon" aria-hidden="true">
              <svg viewBox="0 0 48 56" width="44" height="52">
                <path d="M4 2h40v48l-5-4-5 4-5-4-5 4-5-4-5 4-5-4-5 4z" fill="#fffaf0" stroke="#8f3d1f" strokeWidth="2" strokeLinejoin="round" />
                <path d="M11 14h26M11 22h26M11 30h16" stroke="#b8532e" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </span>
            <strong>Drop a receipt here, or choose a file</strong>
            <span className="muted">JPG, PNG, PDF, TXT or CSV · up to 15 MB</span>
            <input ref={inputRef} type="file" aria-label="Receipt file" accept={ACCEPT} disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); e.target.value = ""; }} />
          </label>

          <div className="scan-alt">
            <button className="btn" onClick={() => void trySample()} disabled={!!busy}>
              Try the sample receipt image
            </button>
            <button className="btn" onClick={() => setPasteOpen((v) => !v)} aria-expanded={pasteOpen}>
              Paste receipt text
            </button>
            <button
              className="btn"
              onClick={() => {
                keyRef.current += 1;
                setEditText("");
                setReview({ key: keyRef.current, text: "", source: "manual", previewUrl: null, notes: [], ocrConfidence: null, parsed: null, draft: emptyDraft(today), fileName: "" });
              }}
            >
              Enter manually
            </button>
          </div>

          {pasteOpen && (
            <div className="paste">
              <label htmlFor="paste-text">Receipt text</label>
              <textarea id="paste-text" rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={"STORE NAME\n2026-03-14\nItem one   4.50\nTOTAL   4.50"} />
              <button className="btn primary" disabled={!pasted.trim()} onClick={() => open(pasted, { source: "text", previewUrl: null, notes: [], ocrConfidence: null }, "pasted text")}>
                Read this text
              </button>
            </div>
          )}

          {busy && (
            <div className="progress" role="status" aria-live="polite">
              <progress max={100} value={pct} aria-label="Reading receipt" />
              <span>
                {busy.stage}
                {busy.progress > 0 ? ` · ${pct}%` : "…"}
              </span>
            </div>
          )}
          {error && (
            <p className="errors" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      {review && (
        <div className="review">
          <aside className="source" aria-label="Receipt source">
            <div className="source-head">
              <strong>{review.fileName || "Manual entry"}</strong>
              <span className="chip">{sourceLabel(review.source)}</span>
            </div>
            {review.previewUrl && <img className="preview" src={review.previewUrl} alt="Uploaded receipt" />}
            {review.source !== "manual" && (
              <details open={!review.previewUrl}>
                <summary>Extracted text</summary>
                <textarea aria-label="Extracted text" rows={12} value={editText} onChange={(e) => setEditText(e.target.value)} />
                <button className="btn small" onClick={() => reparse(editText)}>
                  Re-parse text
                </button>
                <p className="muted small-print">Fix a misread character here, then re-parse. This replaces the form on the right.</p>
              </details>
            )}
          </aside>
          <div className="review-form">
            <h3>Review before saving</h3>
            <ReceiptForm
              key={review.key}
              initial={review.draft}
              meta={{ parsed: review.parsed, notes: review.notes, ocrConfidence: review.ocrConfidence }}
              currency={settings.currency}
              onSave={(t) => {
                onSave(t);
                setReview(null);
              }}
              onCancel={() => setReview(null)}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function sourceLabel(s: TransactionSource): string {
  return { "image-ocr": "Image · OCR", "pdf-text": "PDF · text layer", "pdf-ocr": "PDF · OCR", text: "Text", csv: "CSV", manual: "Manual", sample: "Sample" }[s];
}
