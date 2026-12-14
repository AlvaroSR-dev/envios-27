// Reglas de negocio puras (sin dependencias de React Native) — testeables con node --test.
// La UI consulta estas funciones; la autoridad final es el backend (RLS + triggers).
import type { Role, Shipment, ShipmentStatus, CodeType } from './types.ts';

// ---------------------------------------------------------------------------
// Permisos
// ---------------------------------------------------------------------------
export const permissions = {
  canWrite: (role: Role | null | undefined) => role === 'owner' || role === 'member',
  canChangeStatus: (role: Role | null | undefined) => role === 'owner' || role === 'member',
  canManageMembers: (role: Role | null | undefined) => role === 'owner',
  canManageSalesAccounts: (role: Role | null | undefined) => role === 'owner',
  canDeleteShipments: (role: Role | null | undefined) => role === 'owner',
};

// ---------------------------------------------------------------------------
// Usuarios (acceso sin correo)
// ---------------------------------------------------------------------------
/** Nombre reservado del administrador: crea el espacio y da acceso a los demás. */
export const ADMIN_USERNAME = 'admin';
/** Dominio interno: Supabase Auth exige un correo, pero nunca se envía nada. */
export const INTERNAL_EMAIL_DOMAIN = 'usuarios.envios-familia.invalid';
export const MIN_PASSWORD_LENGTH = 6;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Devuelve el motivo del error o null si el nombre es válido. */
export function usernameError(raw: string): string | null {
  const u = normalizeUsername(raw);
  if (u.length < 3) return 'El nombre de usuario debe tener al menos 3 caracteres';
  if (u.length > 20) return 'El nombre de usuario puede tener como máximo 20 caracteres';
  if (!/^[a-z0-9._-]+$/.test(u)) return 'Usa solo letras sin acentos, números, punto, guion o guion bajo';
  return null;
}

export function usernameToEmail(raw: string): string {
  return `${normalizeUsername(raw)}@${INTERNAL_EMAIL_DOMAIN}`;
}

export const isAdminUsername = (raw: string | null | undefined) => normalizeUsername(raw ?? '') === ADMIN_USERNAME;

// ---------------------------------------------------------------------------
// Transiciones de estado
// ---------------------------------------------------------------------------
const transitions: Record<ShipmentStatus, ShipmentStatus[]> = {
  pending: ['sent', 'archived'],
  sent: ['pending', 'archived'], // reabrir si fue un error (auditado)
  archived: ['pending'],
};

export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return transitions[from].includes(to);
}

// ---------------------------------------------------------------------------
// Validación de archivos de etiqueta / foto
// ---------------------------------------------------------------------------
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export const LABEL_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/webp',
  'application/pdf',
] as const;
export type LabelMime = (typeof LABEL_MIME_TYPES)[number];

const EXT_BY_MIME: Record<LabelMime, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/heic': ['heic'],
  'image/heif': ['heif', 'heic'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
};

/** Detecta el tipo real por "magic bytes" (no confiar en la extensión). */
export function sniffMime(head: Uint8Array): LabelMime | null {
  const b = head;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (['heic', 'heix', 'hevc', 'heim', 'heis'].includes(brand)) return 'image/heic';
    if (['mif1', 'msf1'].includes(brand)) return 'image/heif';
  }
  return null;
}

function ascii(b: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...b.slice(start, end));
}

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export type FileCheck =
  | { ok: true; mime: LabelMime }
  | { ok: false; reason: 'too_large' | 'empty' | 'unsupported_type' | 'extension_mismatch' };

export function validateLabelFile(input: { name: string; size: number; head: Uint8Array }): FileCheck {
  if (input.size <= 0) return { ok: false, reason: 'empty' };
  if (input.size > MAX_FILE_BYTES) return { ok: false, reason: 'too_large' };
  const mime = sniffMime(input.head);
  if (!mime) return { ok: false, reason: 'unsupported_type' };
  const ext = extensionOf(input.name);
  // Sin extensión (p. ej. compartido desde otra app) se acepta según contenido.
  if (ext && !EXT_BY_MIME[mime].includes(ext)) return { ok: false, reason: 'extension_mismatch' };
  return { ok: true, mime };
}

export const fileErrorMessages: Record<Exclude<FileCheck, { ok: true }>['reason'], string> = {
  too_large: 'El archivo supera el límite de 15 MB.',
  empty: 'El archivo está vacío.',
  unsupported_type: 'Formato no admitido. Usa JPG, PNG, HEIC, WEBP o PDF.',
  extension_mismatch: 'La extensión no coincide con el contenido del archivo.',
};

export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_');
  return cleaned.slice(-80) || 'archivo';
}

/** Clave de almacenamiento privada, particionada por espacio. Determinista → reintentos idempotentes. */
export function labelObjectKey(workspaceId: string, shipmentId: string, fileName: string) {
  return `${workspaceId}/labels/${shipmentId}/${safeFileName(fileName)}`;
}
export function productPhotoKey(workspaceId: string, productId: string, fileName: string) {
  return `${workspaceId}/products/${productId}/${safeFileName(fileName)}`;
}

// ---------------------------------------------------------------------------
// Bandeja: filtros, búsqueda y orden
// ---------------------------------------------------------------------------
export interface ShipmentFilter {
  status: ShipmentStatus;
  salesAccountId?: string | null;
  carrierLabel?: string | null;
  createdBy?: string | null;
  query?: string;
  sort?: 'created_asc' | 'created_desc' | 'due' | 'sent_desc';
}

export function normalizeText(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function filterShipments(list: Shipment[], f: ShipmentFilter): Shipment[] {
  const q = normalizeText(f.query ?? '');
  const out = list.filter(
    (s) =>
      !s.deletedAt &&
      s.status === f.status &&
      (!f.salesAccountId || s.salesAccountId === f.salesAccountId) &&
      (!f.carrierLabel || s.carrierLabelSnapshot === f.carrierLabel) &&
      (!f.createdBy || s.createdBy === f.createdBy) &&
      (!q ||
        normalizeText(s.productTitleSnapshot).includes(q) ||
        normalizeText(s.notes ?? '').includes(q) ||
        normalizeText(s.labelFileName).includes(q)),
  );
  const sort = f.sort ?? (f.status === 'sent' ? 'sent_desc' : 'created_asc');
  const t = (v: string | null) => (v ? Date.parse(v) : Number.POSITIVE_INFINITY);
  out.sort((a, b) => {
    switch (sort) {
      case 'created_desc':
        return b.createdAt.localeCompare(a.createdAt);
      case 'sent_desc':
        return (b.sentAt ?? '').localeCompare(a.sentAt ?? '');
      case 'due':
        return t(a.dueAt) - t(b.dueAt) || a.createdAt.localeCompare(b.createdAt);
      default:
        return a.createdAt.localeCompare(b.createdAt);
    }
  });
  return out;
}

/** Envíos existentes con la misma etiqueta: se avisa, nunca se fusiona. */
export function findDuplicates(list: Shipment[], sha256: string, excludeId?: string) {
  return list.filter((s) => s.labelSha256 === sha256 && s.id !== excludeId && !s.deletedAt);
}

// ---------------------------------------------------------------------------
// Presentación neutral
// ---------------------------------------------------------------------------
export function relativeTime(iso: string, now: Date = new Date()): string {
  const diff = Math.round((now.getTime() - Date.parse(iso)) / 1000);
  if (diff < 45) return 'ahora mismo';
  const min = Math.round(diff / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ayer';
  if (d < 30) return `hace ${d} días`;
  return new Date(iso).toLocaleDateString('es-ES');
}

export function isOverdue(s: Pick<Shipment, 'status' | 'dueAt'>, now: Date = new Date()): boolean {
  return s.status === 'pending' && !!s.dueAt && Date.parse(s.dueAt) < now.getTime();
}

export const codeTypeLabel: Record<CodeType, string> = { qr: 'QR', barcode: 'Barras', unknown: 'Código' };

export const statusLabel: Record<ShipmentStatus, string> = {
  pending: 'Pendiente',
  sent: 'Enviado',
  archived: 'Archivado',
};

export function auditActionLabel(action: string, metadata: Record<string, unknown>): string {
  switch (action) {
    case 'created':
      return 'creó el registro';
    case 'status_changed': {
      const to = metadata.to as ShipmentStatus | undefined;
      if (to === 'sent') return 'marcó como enviado';
      if (to === 'pending') return 'reabrió como pendiente';
      if (to === 'archived') return 'archivó';
      return 'cambió el estado';
    }
    case 'updated': {
      const fields = (metadata.fields as string[] | undefined) ?? [];
      return fields.length ? `editó (${fields.length} campo${fields.length > 1 ? 's' : ''})` : 'editó';
    }
    case 'deleted':
      return 'movió a la papelera';
    case 'restored':
      return 'restauró';
    case 'archived':
      return 'archivó';
    case 'unarchived':
      return 'desarchivó';
    case 'member_removed':
      return 'retiró a un miembro';
    case 'member_added':
      return 'dio acceso a un miembro';
    default:
      return action;
  }
}
