import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AuditEvent,
  Carrier,
  Member,
  Product,
  SalesAccount,
  Shipment,
  UserProfile,
  Workspace,
} from '../domain/types.ts';
import { labelObjectKey, normalizeUsername, productPhotoKey, usernameToEmail } from '../domain/rules.ts';
import type { Backend, CreateShipmentInput } from './backend.ts';
import { NetworkError } from './backend.ts';
import { PermanentError } from './offlineQueue.ts';
import { readBytes } from './localFiles.ts';
import { secureSessionStorage } from './secureStorage.ts';
import * as Crypto from 'expo-crypto';

const BUCKET = 'workspace-files';
const SIGNED_URL_TTL_SECONDS = 120;

type Row = Record<string, any>;

const toWorkspace = (r: Row): Workspace => ({
  id: r.id,
  name: r.name,
  ownerUserId: r.owner_user_id,
  createdAt: r.created_at,
});
const toAccount = (r: Row): SalesAccount => ({
  id: r.id,
  workspaceId: r.workspace_id,
  platform: r.platform,
  displayName: r.display_name,
  userId: r.user_id ?? null,
  archivedAt: r.archived_at,
});
const toCarrier = (r: Row): Carrier => ({
  id: r.id,
  workspaceId: r.workspace_id,
  name: r.name,
  aliases: r.aliases ?? [],
  archivedAt: r.archived_at,
});
const toProduct = (r: Row): Product => ({
  id: r.id,
  workspaceId: r.workspace_id,
  title: r.title,
  photoObjectKey: r.photo_object_key,
  sku: r.sku,
  notes: r.notes,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  archivedAt: r.archived_at,
});
const toShipment = (r: Row): Shipment => ({
  id: r.id,
  workspaceId: r.workspace_id,
  salesAccountId: r.sales_account_id,
  productId: r.product_id,
  productTitleSnapshot: r.product_title_snapshot,
  productPhotoSnapshotKey: r.product_photo_snapshot_key,
  carrierId: r.carrier_id,
  carrierLabelSnapshot: r.carrier_label_snapshot,
  status: r.status,
  labelObjectKey: r.label_object_key,
  labelMimeType: r.label_mime_type,
  labelFileName: r.label_file_name,
  labelSha256: r.label_sha256,
  detectedCodeType: r.detected_code_type,
  dueAt: r.due_at,
  notes: r.notes,
  version: r.version,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
  sentBy: r.sent_by,
  deletedAt: r.deleted_at,
});
const toAudit = (r: Row): AuditEvent => ({
  id: r.id,
  workspaceId: r.workspace_id,
  entityType: r.entity_type,
  entityId: r.entity_id,
  actorUserId: r.actor_user_id,
  action: r.action,
  occurredAt: r.occurred_at,
  metadata: r.metadata ?? {},
});

/** Distingue fallos de red (reintentables) de errores lógicos del servidor. */
function raise(error: PostgrestError | { message: string; code?: string; status?: number } | null): void {
  if (!error) return;
  const code = (error as { code?: string }).code ?? '';
  const isServer = /^[0-9A-Z]{5}$/.test(code) || code.startsWith('PGRST') || (error as { status?: number }).status === 400;
  if (isServer) throw new PermanentError(code, friendly(error.message, code));
  throw new NetworkError(error.message);
}

function authMessage(error: { message: string; code?: string }) {
  const code = error.code ?? '';
  if (code === 'invalid_credentials' || error.message === 'Invalid login credentials') return 'Usuario o contraseña incorrectos';
  if (code === 'user_already_exists' || /already registered/i.test(error.message)) return 'Ese nombre de usuario ya existe';
  if (code === 'weak_password') return 'La contraseña es demasiado corta';
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') return 'Demasiados intentos. Espera un momento.';
  if (/Database error/i.test(error.message)) return 'Nombre de usuario no válido';
  return error.message;
}

function friendly(message: string, code: string) {
  if (code === '42501') return 'No tienes permiso para esta acción.';
  if (code === '40001') return 'Otra persona cambió este envío. Se ha cargado el estado actual.';
  return message.replace(/^CONFLICT: /, '');
}

export function createSupabaseBackend(url: string, anonKey: string): Backend {
  const sb: SupabaseClient = createClient(url, anonKey, {
    auth: {
      storage: secureSessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  if (Platform.OS !== 'web') {
    AppState.addEventListener('change', (s) => {
      if (s === 'active') sb.auth.startAutoRefresh();
      else sb.auth.stopAutoRefresh();
    });
  }

  let profileCache: UserProfile | null = null;

  async function profileFor(userId: string, email?: string): Promise<UserProfile> {
    if (profileCache?.id === userId) return profileCache;
    const { data } = await sb.from('profiles').select('id, display_name, username').eq('id', userId).maybeSingle();
    const username = data?.username ?? email?.split('@')[0] ?? 'usuario';
    profileCache = { id: userId, displayName: data?.display_name ?? username, username };
    return profileCache;
  }

  async function upload(key: string, file: { uri: string; mimeType: string }) {
    const bytes = await readBytes(file.uri);
    // upsert: misma clave determinista → reintento idempotente
    const { error } = await sb.storage.from(BUCKET).upload(key, bytes, { contentType: file.mimeType, upsert: true });
    if (error) {
      const status = Number((error as { statusCode?: string }).statusCode ?? 0);
      if (status >= 400 && status < 500) throw new PermanentError(String(status), error.message);
      throw new NetworkError(error.message);
    }
  }

  const backend: Backend = {
    kind: 'supabase',

    async currentUser() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      return u ? profileFor(u.id, u.email ?? undefined) : null;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, session) => {
        const u = session?.user;
        if (!u) {
          profileCache = null;
          cb(null);
          return;
        }
        // fuera del callback para no bloquear el cliente de auth
        setTimeout(() => {
          profileFor(u.id, u.email ?? undefined).then(cb, () => cb(null));
        }, 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(username, password) {
      const { error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
      if (error) throw new Error(authMessage(error));
    },
    async signUp(username, password) {
      const { data, error } = await sb.auth.signUp({
        email: usernameToEmail(username),
        password,
        options: { data: { username: normalizeUsername(username) } },
      });
      if (error) throw new Error(authMessage(error));
      // Si el proyecto aún exigiera confirmar el correo no habría sesión: avisar claro.
      if (!data.session) throw new Error('La cuenta se creó pero el servidor pide confirmar el correo. Desactiva "Confirm email" en Supabase.');
    },
    async signOut() {
      profileCache = null;
      await sb.auth.signOut();
    },

    async listMemberships() {
      const { data: auth } = await sb.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return [];
      const { data, error } = await sb
        .from('workspace_members')
        .select('role, workspaces(*)')
        .eq('user_id', uid)
        .is('disabled_at', null);
      raise(error);
      return (data ?? []).map((r: Row) => ({ role: r.role, workspace: toWorkspace(r.workspaces) }));
    },
    async createWorkspace(name) {
      const { data, error } = await sb.rpc('create_workspace', { p_name: name });
      raise(error);
      return toWorkspace(data);
    },
    async listPendingUsers(workspaceId) {
      const { data, error } = await sb.rpc('list_pending_users', { p_workspace: workspaceId });
      raise(error);
      return ((data ?? []) as Row[]).map((r) => ({ userId: r.user_id, username: r.username, createdAt: r.created_at }));
    },
    async approveUser(workspaceId, userId) {
      const { error } = await sb.rpc('approve_user', { p_workspace: workspaceId, p_user: userId });
      raise(error);
    },
    async listMembers(workspaceId) {
      const { data, error } = await sb
        .from('workspace_members')
        .select('user_id, role, joined_at, disabled_at')
        .eq('workspace_id', workspaceId);
      raise(error);
      const ids = (data ?? []).map((r: Row) => r.user_id);
      const { data: profiles, error: e2 } = await sb.from('profiles').select('id, display_name').in('id', ids);
      raise(e2);
      const names = new Map((profiles ?? []).map((p: Row) => [p.id, p.display_name]));
      return (data ?? []).map(
        (r: Row): Member => ({
          userId: r.user_id,
          displayName: names.get(r.user_id) ?? 'Usuario',
          role: r.role,
          joinedAt: r.joined_at,
          disabledAt: r.disabled_at,
        }),
      );
    },
    async removeMember(workspaceId, userId) {
      const { error } = await sb.rpc('remove_member', { p_workspace: workspaceId, p_user: userId });
      raise(error);
    },

    async listSalesAccounts(workspaceId) {
      const { data, error } = await sb.from('sales_accounts').select('*').eq('workspace_id', workspaceId).order('display_name');
      raise(error);
      return (data ?? []).map(toAccount);
    },
    async listCarriers(workspaceId) {
      const { data, error } = await sb.from('carriers').select('*').eq('workspace_id', workspaceId).order('created_at');
      raise(error);
      return (data ?? []).map(toCarrier);
    },
    async createCarrier(workspaceId, name) {
      const { data, error } = await sb.from('carriers').insert({ workspace_id: workspaceId, name }).select().single();
      raise(error);
      return toCarrier(data);
    },

    async listProducts(workspaceId) {
      const { data, error } = await sb.from('products').select('*').eq('workspace_id', workspaceId).order('title');
      raise(error);
      return (data ?? []).map(toProduct);
    },
    async saveProduct(workspaceId, id, draft, photo) {
      const productId = id ?? Crypto.randomUUID();
      let photoKey: string | undefined;
      if (photo) {
        photoKey = productPhotoKey(workspaceId, productId, `${Date.now()}-${photo.name}`);
        await upload(photoKey, photo);
      }
      const values: Row = { title: draft.title, sku: draft.sku, notes: draft.notes };
      if (photoKey) values.photo_object_key = photoKey;
      const q = id
        ? sb.from('products').update(values).eq('id', id)
        : sb.from('products').insert({ ...values, id: productId, workspace_id: workspaceId });
      const { data, error } = await q.select().single();
      raise(error);
      return toProduct(data);
    },
    async setProductArchived(id, archived) {
      const { error } = await sb.from('products').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id);
      raise(error);
    },

    async listShipments(workspaceId) {
      const { data, error } = await sb
        .from('shipments')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true })
        .limit(1000);
      raise(error);
      return (data ?? []).map(toShipment);
    },
    async createShipment({ id, workspaceId, draft, label, productPhotoKey: photoKey }: CreateShipmentInput) {
      const key = labelObjectKey(workspaceId, id, label.name);
      await upload(key, label);
      const { error } = await sb.from('shipments').insert({
        id,
        workspace_id: workspaceId,
        sales_account_id: draft.salesAccountId,
        product_id: draft.productId,
        product_title_snapshot: draft.productTitle,
        product_photo_snapshot_key: photoKey,
        carrier_id: draft.carrierId,
        carrier_label_snapshot: draft.carrierLabel,
        label_object_key: key,
        label_mime_type: label.mimeType,
        label_file_name: label.name,
        label_sha256: label.sha256,
        detected_code_type: draft.codeType,
        due_at: draft.dueAt,
        notes: draft.notes,
      });
      // 23505 = ya existe: un reintento previo llegó al servidor → éxito idempotente
      if (error && error.code === '23505') return;
      raise(error);
    },
    async updateShipment(id, patch) {
      const map: Row = {};
      if (patch.productTitleSnapshot !== undefined) map.product_title_snapshot = patch.productTitleSnapshot;
      if (patch.carrierId !== undefined) map.carrier_id = patch.carrierId;
      if (patch.carrierLabelSnapshot !== undefined) map.carrier_label_snapshot = patch.carrierLabelSnapshot;
      if (patch.salesAccountId !== undefined) map.sales_account_id = patch.salesAccountId;
      if (patch.detectedCodeType !== undefined) map.detected_code_type = patch.detectedCodeType;
      if (patch.dueAt !== undefined) map.due_at = patch.dueAt;
      if (patch.notes !== undefined) map.notes = patch.notes;
      const { error } = await sb.from('shipments').update(map).eq('id', id);
      raise(error);
    },
    async setShipmentStatus(id, to, expected) {
      const { error } = await sb.rpc('set_shipment_status', { p_id: id, p_to: to, p_expected: expected });
      raise(error);
    },
    async setShipmentDeleted(id, deleted) {
      const { error } = await sb.from('shipments').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id);
      raise(error);
    },

    async listAudit(workspaceId, entityId) {
      let q = sb.from('audit_events').select('*').eq('workspace_id', workspaceId).order('occurred_at', { ascending: false }).limit(200);
      if (entityId) q = q.eq('entity_id', entityId);
      const { data, error } = await q;
      raise(error);
      return (data ?? []).map(toAudit);
    },

    async fileUrl(objectKey) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(objectKey, SIGNED_URL_TTL_SECONDS);
      if (error || !data) throw new NetworkError(error?.message ?? 'No se pudo obtener el archivo');
      return data.signedUrl;
    },
  };
  return backend;
}
