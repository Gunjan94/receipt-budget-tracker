/**
 * PDF text extraction with PDF.js. If a PDF has no usable text layer (a scan), pages are rendered
 * to a canvas so the caller can run them through OCR. The PDF.js worker is bundled by Vite and
 * fonts/CMaps/WASM are served from /vendor/pdfjs.
 */
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

type PdfJs = typeof import("pdfjs-dist");

let lib: Promise<PdfJs> | null = null;

function getLib(): Promise<PdfJs> {
  if (!lib) {
    lib = import("pdfjs-dist").then((m) => {
      m.GlobalWorkerOptions.workerSrc = workerUrl;
      return m;
    });
  }
  return lib;
}

function vendorBase(): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, "")}/vendor/pdfjs`;
}

const MAX_PAGES = 3;

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  hasEOL?: boolean;
}

/** Group text items into lines by y position; wide horizontal gaps become multiple spaces (column layout). */
function itemsToLines(items: TextItemLike[]): string[] {
  const rows: { y: number; parts: { x: number; w: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const x = it.transform[4];
    const y = it.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, w: it.width, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    r.parts.sort((a, b) => a.x - b.x);
    let line = "";
    let endX = 0;
    r.parts.forEach((p, i) => {
      if (i > 0) line += p.x - endX > 14 ? "    " : " ";
      line += p.s.trim();
      endX = p.x + p.w;
    });
    return line;
  });
}

export interface PdfExtraction {
  text: string;
  /** Rendered page images when the PDF has no text layer. */
  pageImages: Blob[];
}

export async function extractPdf(data: ArrayBuffer): Promise<PdfExtraction> {
  const pdfjs = await getLib();
  const base = vendorBase();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(data),
    standardFontDataUrl: `${base}/standard_fonts/`,
    cMapUrl: `${base}/cmaps/`,
    cMapPacked: true,
    wasmUrl: `${base}/wasm/`,
  }).promise;
  const pages = Math.min(doc.numPages, MAX_PAGES);
  const lines: string[] = [];
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    lines.push(...itemsToLines(content.items as unknown as TextItemLike[]));
  }
  const text = lines.join("\n");
  if (text.replace(/\s/g, "").length >= 20) return { text, pageImages: [] };

  const pageImages: Blob[] = [];
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 2.2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) pageImages.push(blob);
  }
  return { text: "", pageImages };
}
