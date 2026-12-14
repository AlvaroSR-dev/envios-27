// Estado global: backend, sesión, espacio activo, cola offline y conectividad.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { QueryClient, QueryClientProvider, focusManager, onlineManager, useQueryClient } from '@tanstack/react-query';
import type { Role, UserProfile, WorkspaceMembership } from '../domain/types.ts';
import type { Backend } from './backend.ts';
import { createDemoBackend } from './demoBackend.ts';
import { createSupabaseBackend } from './supabaseBackend.ts';
import { OfflineQueue, type QueueEntry } from './offlineQueue.ts';
import { cachedQuery, clearCache } from './cache.ts';
import { deleteOutboxFile, wipeLocalFiles } from './localFiles.ts';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const backend: Backend =
  SUPABASE_URL && SUPABASE_ANON_KEY ? createSupabaseBackend(SUPABASE_URL, SUPABASE_ANON_KEY) : createDemoBackend();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});

// Solo se usa isConnected: sin sondeo de alcanzabilidad (en web pedía "/" del dominio,
// que en GitHub Pages da 404).
NetInfo.configure({ reachabilityShouldRun: () => false });

// Revalidar al volver al primer plano y al recuperar red
onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false)));
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
}

export const qk = {
  memberships: ['memberships'] as const,
  shipments: (ws: string) => ['shipments', ws] as const,
  products: (ws: string) => ['products', ws] as const,
  accounts: (ws: string) => ['accounts', ws] as const,
  carriers: (ws: string) => ['carriers', ws] as const,
  members: (ws: string) => ['members', ws] as const,
  audit: (ws: string, entity?: string) => ['audit', ws, entity ?? 'all'] as const,
};

async function loadMemberships(userId: string) {
  let list: WorkspaceMembership[];
  try {
    // con caché: sin red se mantienen los espacios conocidos
    list = (await cachedQuery(`memberships:${userId}`, () => backend.listMemberships())).data;
  } catch {
    list = [];
  }
  const saved = await AsyncStorage.getItem('active-workspace');
  return { list, saved };
}

interface AppContextValue {
  backend: Backend;
  user: UserProfile | null;
  authReady: boolean;
  memberships: WorkspaceMembership[] | null;
  workspaceId: string | null;
  role: Role | null;
  setWorkspaceId: (id: string) => void;
  refreshMemberships: () => Promise<void>;
  queue: OfflineQueue;
  queueEntries: QueueEntry[];
  isOnline: boolean;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp fuera de AppProvider');
  return ctx;
}

function Inner({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Espacios asociados al usuario que los cargó: al cambiar de usuario vuelven a "cargando"
  const [membershipState, setMembershipState] = useState<{ userId: string; list: WorkspaceMembership[] } | null>(null);
  const memberships = user && membershipState?.userId === user.id ? membershipState.list : null;
  const [workspaceId, setWorkspaceIdState] = useState<string | null>(null);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [isOnline, setIsOnline] = useState(true);

  const [queue] = useState(
    () =>
      new OfflineQueue(AsyncStorage, async (m) => {
      if (m.kind === 'createShipment') {
        await backend.createShipment({
          id: m.shipmentId,
          workspaceId: m.workspaceId,
          draft: m.draft,
          label: m.label,
          productPhotoKey: m.productPhotoKey,
        });
        deleteOutboxFile(m.label.uri);
      } else {
        try {
          await backend.setShipmentStatus(m.shipmentId, m.to, m.expected);
        } finally {
          client.invalidateQueries({ queryKey: ['audit', m.workspaceId] });
        }
      }
      client.invalidateQueries({ queryKey: qk.shipments(m.workspaceId) });
      }),
  );

  useEffect(() => {
    const unsub = queue.subscribe(setQueueEntries);
    queue.load().then(() => queue.flush());
    return unsub;
  }, [queue]);

  // Conectividad: al recuperar red se vacía la cola y se refresca
  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => {
      const online = s.isConnected !== false;
      setIsOnline(online);
      if (online) {
        queue.flush();
        client.invalidateQueries();
      }
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') queue.flush();
    });
    return () => {
      unsub();
      sub.remove();
    };
  }, [queue, client]);

  const userId = user?.id ?? null;
  const applyMemberships = useCallback((uid: string, list: WorkspaceMembership[], saved: string | null) => {
    setWorkspaceIdState((current) => {
      const candidate = current ?? saved;
      if (candidate && list.some((m) => m.workspace.id === candidate)) return candidate;
      return list[0]?.workspace.id ?? null;
    });
    setMembershipState({ userId: uid, list });
  }, []);

  const refreshMemberships = useCallback(async () => {
    if (!userId) return;
    const r = await loadMemberships(userId);
    applyMemberships(userId, r.list, r.saved);
  }, [userId, applyMemberships]);

  useEffect(() => {
    let alive = true;
    const apply = (u: UserProfile | null) => {
      if (!alive) return;
      setUser(u);
      setAuthReady(true);
    };
    backend.currentUser().then(apply, () => apply(null));
    const unsub = backend.onAuthChange(apply);
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    loadMemberships(userId).then((r) => {
      if (alive) applyMemberships(userId, r.list, r.saved);
    });
    return () => {
      alive = false;
    };
  }, [userId, applyMemberships]);

  const setWorkspaceId = useCallback(
    (id: string) => {
      setWorkspaceIdState(id);
      AsyncStorage.setItem('active-workspace', id);
      client.invalidateQueries();
    },
    [client],
  );

  const signOut = useCallback(async () => {
    await backend.signOut();
    // Borrado local en dispositivos compartidos: caché, cola y etiquetas descargadas
    await queue.reset();
    await clearCache();
    wipeLocalFiles();
    client.clear();
    setWorkspaceIdState(null);
  }, [client, queue]);

  const role = memberships?.find((m) => m.workspace.id === workspaceId)?.role ?? null;

  const value = useMemo<AppContextValue>(
    () => ({
      backend,
      user,
      authReady,
      memberships,
      workspaceId,
      role,
      setWorkspaceId,
      refreshMemberships,
      queue,
      queueEntries,
      isOnline,
      signOut,
    }),
    [user, authReady, memberships, workspaceId, role, setWorkspaceId, refreshMemberships, queue, queueEntries, isOnline, signOut],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Inner>{children}</Inner>
    </QueryClientProvider>
  );
}
