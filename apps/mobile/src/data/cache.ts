// Caché local de metadatos para uso offline. Backend = autoridad: si la red
// responde se sobrescribe; si falla se sirve la última copia sincronizada.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermanentError } from './offlineQueue.ts';

const PREFIX = 'cache:v1:';

export interface Cached<T> {
  data: T;
  syncedAt: string;
  fromCache: boolean;
}

export async function cachedQuery<T>(key: string, fetcher: () => Promise<T>): Promise<Cached<T>> {
  try {
    const data = await fetcher();
    const syncedAt = new Date().toISOString();
    AsyncStorage.setItem(PREFIX + key, JSON.stringify({ data, syncedAt })).catch(() => undefined);
    return { data, syncedAt, fromCache: false };
  } catch (err) {
    if (err instanceof PermanentError) throw err;
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) throw err;
    const parsed = JSON.parse(raw) as { data: T; syncedAt: string };
    return { ...parsed, fromCache: true };
  }
}

/** Al cerrar sesión: borrar caché local (dispositivos compartidos). */
export async function clearCache() {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX) || k === 'offline-queue:v1' || k === 'active-workspace'));
}
