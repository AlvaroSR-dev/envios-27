// Interpreta el texto (OCR) de una captura de "Etiqueta digital" de Vinted.
// Formato de referencia, siempre igual:
//   Empresa de paquetería
//   <transportista>            p. ej. "InPost Punto Pack | Locker", "Vinted Go", "Correos Domicilio"
//   Pedido
//   <título del artículo, 1-3 líneas>
//   Destinatario ...           (NO se guarda: es dato del comprador)
//   Entrega estimada / Validez del código <mes día>
// Lógica pura: sin dependencias de React Native, testeable con node --test.
import type { CodeType } from './types.ts';
import { normalizeText } from './rules.ts';

export type KnownCarrier = 'Correos' | 'InPost' | 'Vinted Go' | 'SEUR' | 'GLS' | 'UPS' | 'MRW' | 'Packlink';

export interface LabelScan {
  carrier: KnownCarrier | null;
  title: string | null;
  codeType: CodeType;
  /** ISO de fin de día si la captura trae "Validez del código". */
  dueAt: string | null;
}

const CARRIER_PATTERNS: [RegExp, KnownCarrier][] = [
  [/vinted\s*go/, 'Vinted Go'],
  [/in\s*post/, 'InPost'],
  [/correos/, 'Correos'],
  [/\bseur\b/, 'SEUR'],
  [/\bgls\b/, 'GLS'],
  [/\bups\b/, 'UPS'],
  [/\bmrw\b/, 'MRW'],
  [/packlink/, 'Packlink'],
];

// Cabeceras de sección: el título termina en cuanto aparece una.
const STOP = /^(destinatario|entrega estimada|validez|empresa de paqueter|direccion|punto de|codigo de|estado|importe|total|escanear)/;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function detectCarrier(text: string): KnownCarrier | null {
  const t = normalizeText(text);
  for (const [re, name] of CARRIER_PATTERNS) if (re.test(t)) return name;
  return null;
}

/** Quita basura típica del OCR en los bordes (iconos, miniatura del producto). */
function cleanTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/(\d)\s?cem\b/gi, '$1cm') // confusión típica del OCR
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N})\]]+$/u, '')
    .trim()
    .slice(0, 120);
}

/**
 * La miniatura del artículo está a la derecha del título y el OCR a veces la
 * lee como una letra o símbolo suelto al final de la línea ("... placa E").
 * Se quita ese último carácter aislado, salvo tallas (S, M, L, X) y números.
 */
function dropThumbnailNoise(line: string): string {
  return line.replace(/\s+[^\s\dSMLX]$/i, '').replace(/\s+[^\p{L}\p{N}\s]+$/u, '');
}

function parseValidity(text: string, now: Date): string | null {
  const m = normalizeText(text).match(/validez del codigo\s*:?\s*(\d{1,2})?\s*(?:de\s+)?([a-z]+)\s*(\d{1,2})?/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]);
  const day = Number(m[1] ?? m[3]);
  if (month < 0 || !day || day > 31) return null;
  let year = now.getFullYear();
  const candidate = new Date(year, month, day, 23, 59, 0);
  // Diciembre visto en enero → es del año anterior; enero visto en diciembre → del siguiente.
  if (candidate.getTime() < now.getTime() - 60 * 86400e3) year += 1;
  else if (candidate.getTime() > now.getTime() + 300 * 86400e3) year -= 1;
  return new Date(year, month, day, 23, 59, 0).toISOString();
}

export function parseLabelText(lines: string[], now: Date = new Date()): LabelScan {
  const clean = lines.flatMap((l) => l.split('\n')).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const norm = clean.map(normalizeText);

  // Transportista: la línea tras "Empresa de paquetería" (o el resto de esa misma línea).
  let carrier: KnownCarrier | null = null;
  const ci = norm.findIndex((l) => l.startsWith('empresa de paqueter'));
  if (ci >= 0) {
    const sameLine = clean[ci].replace(/^empresa de paqueter[ií]a\s*:?/i, '');
    carrier = detectCarrier(sameLine) ?? (clean[ci + 1] ? detectCarrier(clean[ci + 1]) : null);
  }
  if (!carrier) carrier = detectCarrier(clean.join(' '));

  // Título: líneas tras "Pedido" hasta la siguiente cabecera (máx. 3).
  let title: string | null = null;
  const pi = norm.findIndex((l) => /^pedido\b/.test(l));
  if (pi >= 0) {
    const parts: string[] = [];
    const rest = clean[pi].replace(/^pedido\s*:?/i, '').trim();
    if (rest) parts.push(rest);
    for (let i = pi + 1; i < clean.length && parts.length < 3; i++) {
      if (STOP.test(norm[i])) break;
      parts.push(clean[i]);
    }
    const t = cleanTitle(parts.map(dropThumbnailNoise).join(' '));
    title = t.length >= 3 ? t : null;
  }

  const codeType: CodeType = carrier === 'Correos' ? 'barcode' : carrier === 'InPost' || carrier === 'Vinted Go' ? 'qr' : 'unknown';
  const validity = clean.findIndex((_, i) => norm[i].startsWith('validez del codigo'));
  const dueAt = validity >= 0 ? parseValidity(`${clean[validity]} ${clean[validity + 1] ?? ''}`, now) : null;

  return { carrier, title, codeType, dueAt };
}

/** Producto del catálogo cuyo título coincide con el detectado (o null). */
export function bestProductMatch<T extends { title: string }>(title: string | null, products: T[]): T | null {
  if (!title) return null;
  const words = (s: string) => new Set(normalizeText(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1));
  const a = words(title);
  let best: { p: T; score: number } | null = null;
  for (const p of products) {
    const b = words(p.title);
    if (!a.size || !b.size) continue;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter++;
    const score = inter / (a.size + b.size - inter);
    if (!best || score > best.score) best = { p, score };
  }
  return best && best.score >= 0.75 ? best.p : null;
}
