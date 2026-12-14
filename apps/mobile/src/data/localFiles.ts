// Acceso a archivos del dispositivo: lectura, hash y caché offline de etiquetas.
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import type { LocalFile, Shipment } from '../domain/types.ts';
import { extensionOf, validateLabelFile, fileErrorMessages } from '../domain/rules.ts';

const isWeb = Platform.OS === 'web';

export async function readBytes(uri: string): Promise<Uint8Array> {
  if (isWeb) {
    const res = await fetch(uri);
    return new Uint8Array(await res.arrayBuffer());
  }
  return new File(uri).bytes();
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Valida tipo real/tamaño y calcula hash. Lanza Error con mensaje para el usuario. */
export async function prepareLabel(file: { uri: string; name: string; size?: number | null }) {
  const bytes = await readBytes(file.uri);
  const check = validateLabelFile({ name: file.name, size: bytes.byteLength, head: bytes.subarray(0, 16) });
  if (!check.ok) throw new Error(fileErrorMessages[check.reason]);
  const sha256 = await sha256Hex(bytes);
  const local: LocalFile & { sha256: string } = {
    uri: file.uri,
    name: file.name || `etiqueta.${check.mime === 'application/pdf' ? 'pdf' : 'jpg'}`,
    mimeType: check.mime,
    size: bytes.byteLength,
    sha256,
  };
  return local;
}

/**
 * Copia el archivo elegido al almacenamiento de la app para que la mutación
 * offline siga teniendo acceso aunque el sistema limpie la caché del selector.
 */
export function persistPickedFile(file: LocalFile, id: string): LocalFile {
  if (isWeb) return file;
  const dir = new Directory(Paths.document, 'outbox');
  if (!dir.exists) dir.create({ intermediates: true });
  const dest = new File(dir, `${id}.${extensionOf(file.name) || 'bin'}`);
  if (!dest.exists) new File(file.uri).copySync(dest);
  return { ...file, uri: dest.uri };
}

export function deleteOutboxFile(uri: string) {
  if (isWeb) return;
  try {
    const f = new File(uri);
    if (f.exists && f.uri.includes('/outbox/')) f.delete();
  } catch {
    // ignorar
  }
}

// ---------------------------------------------------------------------------
// Caché offline de etiquetas descargadas (solo nativo)
// ---------------------------------------------------------------------------
function labelsDir() {
  const dir = new Directory(Paths.document, 'labels');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function cachedLabelFile(s: Pick<Shipment, 'id' | 'labelFileName'>) {
  return new File(labelsDir(), `${s.id}.${extensionOf(s.labelFileName) || 'bin'}`);
}

export const offlineSupported = !isWeb;

export function isLabelDownloaded(s: Pick<Shipment, 'id' | 'labelFileName'>): boolean {
  if (isWeb) return false;
  try {
    return cachedLabelFile(s).exists;
  } catch {
    return false;
  }
}

/** Devuelve una URI local de la etiqueta, descargándola si aún no está. */
export async function ensureLabelLocal(
  s: Pick<Shipment, 'id' | 'labelFileName' | 'labelObjectKey'>,
  getUrl: (key: string) => Promise<string>,
): Promise<string> {
  if (isWeb) return getUrl(s.labelObjectKey);
  const f = cachedLabelFile(s);
  if (f.exists) return f.uri;
  const url = await getUrl(s.labelObjectKey);
  if (url.startsWith('file:')) {
    new File(url).copySync(f);
    return f.uri;
  }
  const downloaded = await File.downloadFileAsync(url, f);
  return downloaded.uri;
}

export function removeLabelLocal(s: Pick<Shipment, 'id' | 'labelFileName'>) {
  if (isWeb) return;
  const f = cachedLabelFile(s);
  if (f.exists) f.delete();
}

/** Borrado local al cerrar sesión (política de dispositivos compartidos). */
export function wipeLocalFiles() {
  if (isWeb) return;
  for (const name of ['labels', 'outbox']) {
    const d = new Directory(Paths.document, name);
    if (d.exists) d.delete();
  }
}
