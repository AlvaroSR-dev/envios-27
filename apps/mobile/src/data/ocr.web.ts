// OCR en el navegador con tesseract.js (WebAssembly). La imagen se procesa en
// local; el worker, el núcleo y el modelo de español los sirve la propia web
// desde /ocr (ver scripts/copy-ocr-assets.mjs), sin CDN externa.
import type { Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

function getWorker() {
  const base = `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/ocr`;
  workerPromise ??= import('tesseract.js').then(({ createWorker }) =>
    createWorker('spa', undefined, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base }),
  );
  return workerPromise;
}

function loadImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo leer la imagen'));
    img.src = uri;
  });
}

/** Escala de grises e inversión si la captura está en modo oscuro (tesseract lee mejor texto oscuro sobre claro). */
async function preprocess(uri: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(uri);
  const scale = img.naturalWidth < 1000 ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth * scale;
  canvas.height = img.naturalHeight * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = g;
    sum += g;
  }
  if (sum / (px.length / 4) < 128) {
    for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255 - px[i];
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export async function recognizeText(uri: string): Promise<string[] | null> {
  try {
    const [worker, canvas] = await Promise.all([getWorker(), preprocess(uri)]);
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    if (!data.blocks) return data.text.split('\n');
    // A la derecha están la miniatura del artículo y los logos: el OCR los lee
    // como letras sueltas. Se descartan palabras cortas sin dígitos en esa franja.
    const edge = canvas.width * 0.8;
    const lines: string[] = [];
    for (const block of data.blocks)
      for (const para of block.paragraphs)
        for (const line of para.lines) {
          const words = line.words.filter((w) => !(w.bbox.x0 > edge && w.text.length <= 2 && !/\d/.test(w.text)));
          lines.push(words.map((w) => w.text).join(' '));
        }
    return lines;
  } catch {
    workerPromise = null;
    return null;
  }
}
