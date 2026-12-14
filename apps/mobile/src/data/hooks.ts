// Hooks de lectura/escritura para las pantallas. Sin reglas de permisos
// propias: se apoyan en domain/rules y en el backend.
import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import type { LocalFile, Shipment, ShipmentStatus } from '../domain/types.ts';
import type { ShipmentDraft } from '../domain/validation.ts';
import { labelObjectKey } from '../domain/rules.ts';
import { cachedQuery } from './cache.ts';
import { pendingStatusFor } from './offlineQueue.ts';
import { qk, useApp } from './AppProvider.tsx';
import { persistPickedFile } from './localFiles.ts';

export interface ShipmentView extends Shipment {
  /** Hay una mutación local aún no confirmada por el servidor. */
  syncPending: boolean;
  /** URI local para envíos creados offline aún no subidos. */
  localLabelUri?: string;
}

function useWs() {
  const { workspaceId } = useApp();
  return workspaceId ?? '';
}

export function useShipments() {
  const ws = useWs();
  const { backend, queueEntries } = useApp();
  const q = useQuery({
    queryKey: qk.shipments(ws),
    queryFn: () => cachedQuery(`shipments:${ws}`, () => backend.listShipments(ws)),
    enabled: !!ws,
  });

  const data = useMemo<ShipmentView[]>(() => {
    const server = q.data?.data ?? [];
    const ids = new Set(server.map((s) => s.id));
    const views: ShipmentView[] = server.map((s) => {
      const pending = pendingStatusFor(queueEntries, s.id);
      return pending && pending !== s.status ? { ...s, status: pending, syncPending: true } : { ...s, syncPending: false };
    });
    // Altas aún en la cola (creadas sin conexión)
    for (const e of queueEntries) {
      const m = e.mutation;
      if (m.kind !== 'createShipment' || m.workspaceId !== ws || ids.has(m.shipmentId)) continue;
      const t = e.enqueuedAt;
      views.push({
        id: m.shipmentId,
        workspaceId: ws,
        salesAccountId: m.draft.salesAccountId,
        productId: m.draft.productId,
        productTitleSnapshot: m.draft.productTitle,
        productPhotoSnapshotKey: m.productPhotoKey,
        carrierId: m.draft.carrierId,
        carrierLabelSnapshot: m.draft.carrierLabel,
        status: pendingStatusFor(queueEntries, m.shipmentId) ?? 'pending',
        labelObjectKey: labelObjectKey(ws, m.shipmentId, m.label.name),
        labelMimeType: m.label.mimeType,
        labelFileName: m.label.name,
        labelSha256: m.label.sha256,
        detectedCodeType: m.draft.codeType,
        dueAt: m.draft.dueAt,
        notes: m.draft.notes,
        version: 0,
        createdBy: '',
        createdAt: t,
        updatedAt: t,
        sentAt: null,
        sentBy: null,
        deletedAt: null,
        syncPending: true,
        localLabelUri: m.label.uri,
      });
    }
    return views;
  }, [q.data, queueEntries, ws]);

  return { ...q, data, fromCache: q.data?.fromCache ?? false, syncedAt: q.data?.syncedAt };
}

export function useShipment(id: string | undefined) {
  const list = useShipments();
  return { ...list, shipment: list.data.find((s) => s.id === id) ?? null };
}

function useCachedList<T>(key: readonly unknown[], name: string, fn: () => Promise<T[]>) {
  const ws = useWs();
  const q = useQuery({ queryKey: key, queryFn: () => cachedQuery(`${name}:${ws}`, fn), enabled: !!ws });
  return { ...q, data: q.data?.data ?? [] };
}

export function useProducts() {
  const ws = useWs();
  const { backend } = useApp();
  return useCachedList(qk.products(ws), 'products', () => backend.listProducts(ws));
}
export function useSalesAccounts() {
  const ws = useWs();
  const { backend } = useApp();
  return useCachedList(qk.accounts(ws), 'accounts', () => backend.listSalesAccounts(ws));
}
export function useCarriers() {
  const ws = useWs();
  const { backend } = useApp();
  return useCachedList(qk.carriers(ws), 'carriers', () => backend.listCarriers(ws));
}
export function useMembers() {
  const ws = useWs();
  const { backend } = useApp();
  return useCachedList(qk.members(ws), 'members', () => backend.listMembers(ws));
}
export function useAudit(entityId?: string) {
  const ws = useWs();
  const { backend } = useApp();
  return useQuery({ queryKey: qk.audit(ws, entityId), queryFn: () => backend.listAudit(ws, entityId), enabled: !!ws });
}

/** Mapa userId → nombre visible para "Subido por". */
export function useMemberNames() {
  const { data } = useMembers();
  const { user } = useApp();
  return useCallback(
    (id: string | null | undefined) => {
      if (!id) return user?.displayName ?? 'Tú';
      return data.find((m) => m.userId === id)?.displayName ?? (id === user?.id ? user.displayName : 'Miembro');
    },
    [data, user],
  );
}

export function useFileUrl(objectKey: string | null | undefined) {
  const { backend } = useApp();
  return useQuery({
    queryKey: ['file-url', objectKey],
    queryFn: () => backend.fileUrl(objectKey!),
    enabled: !!objectKey,
    staleTime: 60_000, // URLs firmadas de 120 s
    gcTime: 90_000,
  });
}

// ---------------------------------------------------------------------------
// Mutaciones de envíos: pasan por la cola offline con clave idempotente
// ---------------------------------------------------------------------------
export function useCreateShipment() {
  const { queue, workspaceId } = useApp();
  return useCallback(
    async (draft: ShipmentDraft, label: LocalFile & { sha256: string }, productPhotoKey: string | null) => {
      if (!workspaceId) throw new Error('Sin espacio activo');
      const shipmentId = Crypto.randomUUID();
      const stored = persistPickedFile(label, shipmentId);
      await queue.enqueue(shipmentId, {
        kind: 'createShipment',
        shipmentId,
        workspaceId,
        draft,
        label: { ...label, uri: stored.uri },
        productPhotoKey,
      });
      queue.flush();
      return shipmentId;
    },
    [queue, workspaceId],
  );
}

export function useSetStatus() {
  const { queue, workspaceId } = useApp();
  return useCallback(
    async (shipment: Pick<Shipment, 'id' | 'status'>, to: ShipmentStatus) => {
      if (!workspaceId) return;
      await queue.enqueue(Crypto.randomUUID(), {
        kind: 'setStatus',
        shipmentId: shipment.id,
        workspaceId,
        to,
        expected: shipment.status,
      });
      queue.flush();
    },
    [queue, workspaceId],
  );
}

export function useUpdateShipment() {
  const { backend, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; patch: Parameters<typeof backend.updateShipment>[1] }) =>
      backend.updateShipment(args.id, args.patch),
    onSettled: () => {
      client.invalidateQueries({ queryKey: qk.shipments(workspaceId ?? '') });
      client.invalidateQueries({ queryKey: ['audit', workspaceId] });
    },
  });
}
