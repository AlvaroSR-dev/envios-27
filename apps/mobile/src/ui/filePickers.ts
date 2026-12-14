import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import type { LocalFile } from '../domain/types';

type Picked = Pick<LocalFile, 'uri' | 'name'> & { size: number | null; mimeType: string | null };

export async function pickDocument(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf'],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, name: a.name, size: a.size ?? null, mimeType: a.mimeType ?? null };
}

export async function pickImage(source: 'library' | 'camera'): Promise<Picked | null> {
  if (source === 'camera') {
    if (Platform.OS === 'web') return pickImage('library');
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Permiso de cámara denegado. Actívalo en los ajustes del sistema.');
  }
  // quality 1 y sin edición: no recortar ni recomprimir la etiqueta
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false };
  const r = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const ext = a.mimeType === 'image/png' ? 'png' : a.mimeType?.includes('hei') ? 'heic' : 'jpg';
  return { uri: a.uri, name: a.fileName ?? `imagen-${Date.now()}.${ext}`, size: a.fileSize ?? null, mimeType: a.mimeType ?? null };
}
