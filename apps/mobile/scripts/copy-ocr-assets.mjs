// Copia a public/ocr los archivos que necesita tesseract.js en el navegador
// (worker, núcleo WebAssembly y modelo de español), para que la web los sirva
// ella misma y no dependa de ninguna CDN externa. Se ejecuta antes de exportar.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'ocr');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

cpSync(join(nm, 'tesseract.js', 'dist', 'worker.min.js'), join(out, 'worker.min.js'));
// Solo las variantes LSTM (las que usa el OCR por defecto); tesseract elige la adecuada al navegador.
for (const f of readdirSync(join(nm, 'tesseract.js-core'))) {
  if (/^tesseract-core.*-lstm\.wasm\.js$|^tesseract-core-lstm\.wasm\.js$/.test(f)) cpSync(join(nm, 'tesseract.js-core', f), join(out, f));
}
cpSync(join(nm, '@tesseract.js-data', 'spa', '4.0.0_best_int', 'spa.traineddata.gz'), join(out, 'spa.traineddata.gz'));

console.log('OCR:', readdirSync(out).join(', '));
