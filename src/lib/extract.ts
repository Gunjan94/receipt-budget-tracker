import type { TransactionSource } from "../types";
import { csvToReceiptText } from "./csvReceipt";
import type { Progress } from "./ocr";

export interface Extraction {
  text: string;
  source: TransactionSource;
  /** Mean OCR confidence 0..1 when OCR was used. */
  ocrConfidence: number | null;
  /** Object URL for an image preview, when the input was an image. */
  previewUrl: string | null;
  notes: string[];
}

export const ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.txt,.csv,image/jpeg,image/png,image/webp,application/pdf,text/plain,text/csv";
export const MAX_BYTES = 15 * 1024 * 1024;

export type FileKind = "image" | "pdf" | "text" | "csv" | "unsupported";

export function classifyFile(name: string, mime: string): FileKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["jpg", "jpeg", "png", "webp"].includes(ext) || /^image\/(jpeg|png|webp)$/.test(mime)) return "image";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "csv" || mime === "text/csv") return "csv";
  if (ext === "txt" || mime === "text/plain") return "text";
  return "unsupported";
}

export async function extractFromFile(file: File, onProgress?: (p: Progress) => void): Promise<Extraction> {
  if (file.size > MAX_BYTES) throw new Error("That file is larger than 15 MB.");
  if (file.size === 0) throw new Error("That file is empty.");
  const kind = classifyFile(file.name, file.type);

  if (kind === "text") {
    return { text: await file.text(), source: "text", ocrConfidence: null, previewUrl: null, notes: [] };
  }
  if (kind === "csv") {
    const { text, structured } = csvToReceiptText(await file.text());
    return {
      text,
      source: "csv",
      ocrConfidence: null,
      previewUrl: null,
      notes: [structured ? "CSV columns recognised: each row became a line item." : "CSV columns were not recognised; rows were read as plain text."],
    };
  }
  if (kind === "image") {
    const { recognizeImage } = await import("./ocr");
    const { text, confidence } = await recognizeImage(file, onProgress);
    return { text, source: "image-ocr", ocrConfidence: confidence, previewUrl: URL.createObjectURL(file), notes: ocrNotes(confidence, text) };
  }
  if (kind === "pdf") {
    onProgress?.({ stage: "reading PDF", progress: 0 });
    const { extractPdf } = await import("./pdf");
    const pdf = await extractPdf(await file.arrayBuffer());
    if (pdf.text) return { text: pdf.text, source: "pdf-text", ocrConfidence: null, previewUrl: null, notes: ["Text taken from the PDF's own text layer (no OCR)."] };
    if (pdf.pageImages.length === 0) throw new Error("This PDF has no readable text or pages.");
    const { recognizeImage } = await import("./ocr");
    const texts: string[] = [];
    let conf = 0;
    for (const [i, img] of pdf.pageImages.entries()) {
      const r = await recognizeImage(img, onProgress);
      texts.push(r.text);
      conf += r.confidence;
      onProgress?.({ stage: `OCR page ${i + 1}/${pdf.pageImages.length}`, progress: 1 });
    }
    const mean = conf / pdf.pageImages.length;
    const text = texts.join("\n");
    return { text, source: "pdf-ocr", ocrConfidence: mean, previewUrl: URL.createObjectURL(pdf.pageImages[0]), notes: ["No text layer in this PDF; pages were rendered and read with OCR.", ...ocrNotes(mean, text)] };
  }
  throw new Error("Unsupported file type. Use JPG, PNG, PDF, TXT or CSV.");
}

function ocrNotes(confidence: number, text: string): string[] {
  const notes: string[] = [];
  if (!text.trim()) notes.push("OCR found no text. Try a sharper, well-lit, flat photo.");
  else if (confidence < 0.7) notes.push(`OCR confidence is low (${Math.round(confidence * 100)}%). Check every field against the receipt.`);
  return notes;
}
