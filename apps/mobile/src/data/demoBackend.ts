// Backend de demostración 100 % local (sin servidor). Se activa cuando no hay
// variables de Supabase. Reproduce las reglas del servidor (autoría, auditoría,
// permisos por rol, idempotencia) para poder probar la app en un solo equipo.
// NO usar con datos reales: no hay cifrado ni sincronización entre dispositivos.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import type {
  AuditEvent,
  Carrier,
  Member,
  PendingUser,
  Product,
  Role,
  SalesAccount,
  Shipment,
  UserProfile,
  Workspace,
} from '../domain/types.ts';
import {
  canTransition,
  extensionOf,
  isAdminUsername,
  labelObjectKey,
  MIN_PASSWORD_LENGTH,
  normalizeUsername,
  permissions,
  productPhotoKey,
  usernameError,
} from '../domain/rules.ts';
import type { Backend } from './backend.ts';
import { PermanentError } from './offlineQueue.ts';
import { readBytes } from './localFiles.ts';

interface DemoUser extends UserProfile {
  password: string;
  createdAt: string;
}
interface DB {
  users: DemoUser[];
  workspaces: Workspace[];
  members: (Member & { workspaceId: string })[];
  accounts: SalesAccount[];
  carriers: Carrier[];
  products: Product[];
  shipments: Shipment[];
  audit: AuditEvent[];
  sessionUserId: string | null;
}

const KEY = 'demo-db:v2';
const empty = (): DB => ({
  users: [],
  workspaces: [],
  members: [],
  accounts: [],
  carriers: [],
  products: [],
  shipments: [],
  audit: [],
  sessionUserId: null,
});

const now = () => new Date().toISOString();
const latency = () => new Promise((r) => setTimeout(r, 120));

export function createDemoBackend(): Backend {
  let db: DB | null = null;
  const listeners = new Set<(u: UserProfile | null) => void>();

  async function load(): Promise<DB> {
    if (!db) {
      const raw = await AsyncStorage.getItem(KEY);
      db = raw ? { ...empty(), ...(JSON.parse(raw) as DB) } : empty();
    }
    return db;
  }
  async function save() {
    await AsyncStorage.setItem(KEY, JSON.stringify(db));
  }
  function me(d: DB): DemoUser {
    const u = d.users.find((x) => x.id === d.sessionUserId);
    if (!u) throw new PermanentError('42501', 'No autenticado');
    return u;
  }
  function roleIn(d: DB, ws: string): Role | null {
    const m = d.members.find((x) => x.workspaceId === ws && x.userId === d.sessionUserId && !x.disabledAt);
    return m?.role ?? null;
  }
  function requireRole(d: DB, ws: string, check: (r: Role | null) => boolean) {
    if (!check(roleIn(d, ws))) throw new PermanentError('42501', 'No tienes permiso para esta acción.');
  }
  function audit(d: DB, ws: string, entityType: string, entityId: string, action: string, metadata: Record<string, unknown> = {}) {
    d.audit.unshift({
      id: Crypto.randomUUID(),
      workspaceId: ws,
      entityType,
      entityId,
      actorUserId: d.sessionUserId,
      action,
      occurredAt: now(),
      metadata,
    });
  }
  /** Cada miembro tiene su vendedor (igual que el trigger del servidor). */
  function syncSeller(d: DB, ws: string, u: DemoUser, active: boolean) {
    const existing = d.accounts.find((a) => a.workspaceId === ws && a.userId === u.id);
    if (existing) existing.archivedAt = active ? null : now();
    else
      d.accounts.push({ id: Crypto.randomUUID(), workspaceId: ws, platform: 'vinted', displayName: u.username, userId: u.id, archivedAt: active ? null : now() });
  }
  const profile = (u: DemoUser): UserProfile => ({ id: u.id, displayName: u.displayName, username: u.username });
  const emit = (u: UserProfile | null) => listeners.forEach((l) => l(u));

  // Archivos locales del modo demo
  async function storeFile(key: string, uri: string, mime: string) {
    if (Platform.OS === 'web') {
      const bytes = await readBytes(uri);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      try {
        await AsyncStorage.setItem(`demo-file:${key}`, `data:${mime};base64,${btoa(bin)}`);
      } catch {
        throw new PermanentError('413', 'El modo demo del navegador no puede guardar archivos tan grandes.');
      }
      return;
    }
    const dir = new Directory(Paths.document, 'demo-files');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, `${key.replace(/\//g, '_')}`);
    if (dest.exists) dest.delete();
    new File(uri).copySync(dest);
  }
  async function fileUrl(key: string) {
    if (Platform.OS === 'web') {
      const v = await AsyncStorage.getItem(`demo-file:${key}`);
      if (!v) throw new PermanentError('404', 'Archivo no encontrado');
      return v;
    }
    return new File(new Directory(Paths.document, 'demo-files'), key.replace(/\//g, '_')).uri;
  }

  const backend: Backend = {
    kind: 'demo',

    async currentUser() {
      const d = await load();
      const u = d.users.find((x) => x.id === d.sessionUserId);
      return u ? profile(u) : null;
    },
    onAuthChange(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    async signIn(username, password) {
      await latency();
      const d = await load();
      const u = d.users.find((x) => x.username === normalizeUsername(username));
      if (!u || u.password !== password) throw new Error('Usuario o contraseña incorrectos');
      d.sessionUserId = u.id;
      await save();
      emit(profile(u));
    },
    async signUp(username, password) {
      await latency();
      const d = await load();
      const name = normalizeUsername(username);
      const invalid = usernameError(name);
      if (invalid) throw new Error(invalid);
      if (d.users.some((x) => x.username === name)) throw new Error('Ese nombre de usuario ya existe');
      if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
      const u: DemoUser = { id: Crypto.randomUUID(), username: name, displayName: name, password, createdAt: now() };
      d.users.push(u);
      d.sessionUserId = u.id;
      await save();
      emit(profile(u));
    },    async signOut() {
      const d = await load();
      d.sessionUserId = null;
      await save();
      emit(null);
    },

    async listMemberships() {
      const d = await load();
      return d.members
        .filter((m) => m.userId === d.sessionUserId && !m.disabledAt)
        .map((m) => ({ role: m.role, workspace: d.workspaces.find((w) => w.id === m.workspaceId)! }))
        .filter((x) => x.workspace);
    },
    async createWorkspace(name) {
      const d = await load();
      const u = me(d);
      if (!isAdminUsername(u.username)) throw new PermanentError('42501', 'Solo el usuario admin puede crear el espacio');
      const ws: Workspace = { id: Crypto.randomUUID(), name: name.trim(), ownerUserId: u.id, createdAt: now() };
      d.workspaces.push(ws);
      d.members.push({ workspaceId: ws.id, userId: u.id, displayName: u.displayName, role: 'owner', joinedAt: now(), disabledAt: null });
      syncSeller(d, ws.id, u, true);
      for (const [n, aliases] of [
        ['Correos', ['correos']],
        ['InPost', ['inpost']],
        ['Vinted Go', ['vinted go', 'vintedgo']],
        ['Otros', []],
      ] as const) {
        d.carriers.push({ id: Crypto.randomUUID(), workspaceId: ws.id, name: n, aliases: [...aliases], archivedAt: null });
      }
      await save();
      return ws;
    },
    async listPendingUsers(workspaceId) {
      const d = await load();
      requireRole(d, workspaceId, permissions.canManageMembers);
      return d.users
        .filter((u) => u.id !== d.sessionUserId && !d.members.some((m) => m.workspaceId === workspaceId && m.userId === u.id && !m.disabledAt))
        .map((u): PendingUser => ({ userId: u.id, username: u.username, createdAt: u.createdAt }));
    },
    async approveUser(workspaceId, userId) {
      const d = await load();
      requireRole(d, workspaceId, permissions.canManageMembers);
      const u = d.users.find((x) => x.id === userId);
      if (!u) throw new PermanentError('P0002', 'Usuario no encontrado');
      const existing = d.members.find((m) => m.workspaceId === workspaceId && m.userId === userId);
      if (existing) {
        existing.disabledAt = null;
        existing.role = 'member';
      } else {
        d.members.push({ workspaceId, userId, displayName: u.displayName, role: 'member', joinedAt: now(), disabledAt: null });
      }
      syncSeller(d, workspaceId, u, true);
      audit(d, workspaceId, 'workspace_members', userId, 'member_added');
      await save();
    },    async listMembers(workspaceId) {
      const d = await load();
      requireRole(d, workspaceId, (r) => r !== null);
      return d.members.filter((m) => m.workspaceId === workspaceId);
    },
    async removeMember(workspaceId, userId) {
      const d = await load();
      requireRole(d, workspaceId, permissions.canManageMembers);
      const ws = d.workspaces.find((w) => w.id === workspaceId);
      if (ws?.ownerUserId === userId) throw new PermanentError('22023', 'No se puede retirar al propietario');
      const m = d.members.find((x) => x.workspaceId === workspaceId && x.userId === userId);
      if (m) m.disabledAt = now();
      const seller = d.users.find((x) => x.id === userId);
      if (seller) syncSeller(d, workspaceId, seller, false);
      audit(d, workspaceId, 'workspace_members', userId, 'member_removed');
      await save();
    },

    async listSalesAccounts(workspaceId) {
      const d = await load();
      requireRole(d, workspaceId, (r) => r !== null);
      return d.accounts.filter((a) => a.workspaceId === workspaceId);
    },
    async listCarriers(workspaceId) {
      const d = await load();
      requireRole(d, workspaceId, (r) => r !== null);
      return d.carriers.filter((c) => c.workspaceId === workspaceId);
    },
    async createCarrier(workspaceId, name) {
      const d = await load();
      requireRole(d, workspaceId, permissions.canWrite);
      const c: Carrier = { id: Crypto.randomUUID(), workspaceId, name: name.trim(), aliases: [], archivedAt: null };
      d.carriers.push(c);
      await save();
      return c;
    },

    async listProducts(workspaceId) {
      const d = await load();
      requireRole(d, workspaceId, (r) => r !== null);
      return d.products.filter((p) => p.workspaceId === workspaceId);
    },
    async saveProduct(workspaceId, id, draft, photo) {
      await latency();
      const d = await load();
      requireRole(d, workspaceId, permissions.canWrite);
      const productId = id ?? Crypto.randomUUID();
      let photoKey: string | null = null;
      if (photo) {
        photoKey = productPhotoKey(workspaceId, productId, `${Date.now()}-${photo.name}`);
        await storeFile(photoKey, photo.uri, photo.mimeType);
      }
      let p = d.products.find((x) => x.id === productId);
      if (p) {
        Object.assign(p, { title: draft.title, sku: draft.sku, notes: draft.notes, updatedAt: now() });
        if (photoKey) p.photoObjectKey = photoKey;
        audit(d, workspaceId, 'products', p.id, 'updated');
      } else {
        p = {
          id: productId,
          workspaceId,
          title: draft.title,
          sku: draft.sku,
          notes: draft.notes,
          photoObjectKey: photoKey,
          createdBy: me(d).id,
          createdAt: now(),
          updatedAt: now(),
          archivedAt: null,
        };
        d.products.push(p);
        audit(d, workspaceId, 'products', p.id, 'created');
      }
      await save();
      return p;
    },
    async setProductArchived(id, archived) {
      const d = await load();
      const p = d.products.find((x) => x.id === id);
      if (!p) return;
      requireRole(d, p.workspaceId, permissions.canWrite);
      p.archivedAt = archived ? now() : null;
      audit(d, p.workspaceId, 'products', id, archived ? 'archived' : 'unarchived');
      await save();
    },

    async listShipments(workspaceId) {
      await latency();
      const d = await load();
      const role = roleIn(d, workspaceId);
      requireRole(d, workspaceId, (r) => r !== null);
      return d.shipments.filter((s) => s.workspaceId === workspaceId && (!s.deletedAt || role === 'owner'));
    },
    async createShipment({ id, workspaceId, draft, label, productPhotoKey: photoKey }) {
      await latency();
      const d = await load();
      requireRole(d, workspaceId, permissions.canWrite);
      if (d.shipments.some((s) => s.id === id)) return; // idempotente
      const key = labelObjectKey(workspaceId, id, label.name || `etiqueta.${extensionOf(label.name)}`);
      await storeFile(key, label.uri, label.mimeType);
      const t = now();
      d.shipments.push({
        id,
        workspaceId,
        salesAccountId: draft.salesAccountId,
        productId: draft.productId,
        productTitleSnapshot: draft.productTitle,
        productPhotoSnapshotKey: photoKey,
        carrierId: draft.carrierId,
        carrierLabelSnapshot: draft.carrierLabel,
        status: 'pending',
        labelObjectKey: key,
        labelMimeType: label.mimeType,
        labelFileName: label.name,
        labelSha256: label.sha256,
        detectedCodeType: draft.codeType,
        dueAt: draft.dueAt,
        notes: draft.notes,
        version: 1,
        createdBy: me(d).id, // de la sesión, nunca del formulario
        createdAt: t,
        updatedAt: t,
        sentAt: null,
        sentBy: null,
        deletedAt: null,
      });
      audit(d, workspaceId, 'shipments', id, 'created');
      await save();
    },
    async updateShipment(id, patch) {
      const d = await load();
      const s = d.shipments.find((x) => x.id === id);
      if (!s) throw new PermanentError('P0002', 'Envío no encontrado');
      requireRole(d, s.workspaceId, permissions.canWrite);
      const fields = Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== (s as unknown as Record<string, unknown>)[k]);
      Object.assign(s, patch, { updatedAt: now(), version: s.version + 1 });
      audit(d, s.workspaceId, 'shipments', id, 'updated', { fields });
      await save();
    },
    async setShipmentStatus(id, to, expected) {
      await latency();
      const d = await load();
      const s = d.shipments.find((x) => x.id === id && !x.deletedAt);
      if (!s) throw new PermanentError('P0002', 'Envío no encontrado');
      requireRole(d, s.workspaceId, permissions.canChangeStatus);
      if (s.status === to) return;
      if (s.status !== expected || !canTransition(s.status, to)) {
        throw new PermanentError('40001', 'Otra persona cambió este envío. Se ha cargado el estado actual.');
      }
      const from = s.status;
      s.status = to;
      s.sentAt = to === 'sent' ? now() : to === 'pending' ? null : s.sentAt;
      s.sentBy = to === 'sent' ? me(d).id : to === 'pending' ? null : s.sentBy;
      s.version += 1;
      s.updatedAt = now();
      audit(d, s.workspaceId, 'shipments', id, 'status_changed', { from, to });
      await save();
    },
    async setShipmentDeleted(id, deleted) {
      const d = await load();
      const s = d.shipments.find((x) => x.id === id);
      if (!s) return;
      requireRole(d, s.workspaceId, permissions.canDeleteShipments);
      s.deletedAt = deleted ? now() : null;
      audit(d, s.workspaceId, 'shipments', id, deleted ? 'deleted' : 'restored');
      await save();
    },

    async listAudit(workspaceId, entityId) {
      const d = await load();
      requireRole(d, workspaceId, (r) => r !== null);
      return d.audit.filter((a) => a.workspaceId === workspaceId && (!entityId || a.entityId === entityId)).slice(0, 200);
    },
    fileUrl,
  };
  return backend;
}
