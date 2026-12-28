// Copies the OCR and PDF runtime assets out of node_modules into public/vendor so the
// app never fetches code, WASM or language data from a third-party host at runtime.
import { cpSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));

const out = join(root, "public", "vendor");
rmSync(out, { recursive: true, force: true });

const tess = pkgDir("tesseract.js");
// tesseract.js-core is a dependency of tesseract.js, so resolve it from there rather than from this repo.
const core = dirname(createRequire(join(tess, "package.json")).resolve("tesseract.js-core/package.json"));
const lang = pkgDir("@tesseract.js-data/eng");
const pdfjs = pkgDir("pdfjs-dist");

mkdirSync(join(out, "tesseract", "core"), { recursive: true });
mkdirSync(join(out, "tesseract", "lang"), { recursive: true });

cpSync(join(tess, "dist", "worker.min.js"), join(out, "tesseract", "worker.min.js"));
// Only the LSTM builds are needed (tesseract.js default engine mode).
for (const f of ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]) {
  cpSync(join(core, f), join(out, "tesseract", "core", f));
}
cpSync(join(lang, "4.0.0_best_int", "eng.traineddata.gz"), join(out, "tesseract", "lang", "eng.traineddata.gz"));

for (const d of ["standard_fonts", "wasm", "cmaps"]) {
  if (existsSync(join(pdfjs, d))) cpSync(join(pdfjs, d), join(out, "pdfjs", d), { recursive: true });
}
console.log("vendored OCR + PDF assets into public/vendor");
