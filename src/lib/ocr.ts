import type { Worker as TessWorker } from "tesseract.js";

/**
 * Image OCR via Tesseract.js. Worker, WASM core and English language data are served from
 * /vendor/tesseract (copied from node_modules by scripts/vendor-assets.mjs). Nothing is fetched from a CDN.
 */

export interface Progress {
  stage: string;
  progress: number; // 0..1
}

let workerPromise: Promise<TessWorker> | null = null;
let listener: ((p: Progress) => void) | null = null;

function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return new URL(`${base}/vendor/tesseract/${path}`, window.location.origin).href;
}

async function getWorker(): Promise<TessWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        workerPath: assetUrl("worker.min.js"),
        corePath: assetUrl("core"),
        langPath: assetUrl("lang"),
        gzip: true,
        cacheMethod: "none",
        logger: (m: { status: string; progress: number }) => listener?.({ stage: m.status, progress: m.progress }),
      });
      await worker.setParameters({ preserve_interword_spaces: "1" });
      return worker;
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Scale very small or very large images toward a width Tesseract reads well (about 1400-2400 px). */
export async function prepareImage(blob: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(blob);
    const longest = Math.max(bmp.width, bmp.height);
    let scale = 1;
    if (bmp.width < 1000) scale = Math.min(3, 1400 / bmp.width);
    else if (longest > 3200) scale = 3200 / longest;
    if (Math.abs(scale - 1) < 0.05) {
      bmp.close();
      return blob;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close();
      return blob;
    }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? blob), "image/png"));
  } catch {
    return blob;
  }
}

export async function recognizeImage(blob: Blob, onProgress?: (p: Progress) => void): Promise<{ text: string; confidence: number }> {
  listener = onProgress ?? null;
  onProgress?.({ stage: "loading OCR engine", progress: 0 });
  const worker = await getWorker();
  const prepared = await prepareImage(blob);
  const result = await worker.recognize(prepared);
  listener = null;
  return { text: result.data.text, confidence: result.data.confidence / 100 };
}
