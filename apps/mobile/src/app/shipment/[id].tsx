import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CodeType } from '@/domain/types';
import { auditActionLabel, codeTypeLabel, permissions, relativeTime, statusLabel } from '@/domain/rules';
import { parseDueDate } from '@/domain/validation';
import { qk, useApp } from '@/data/AppProvider';
import { useAudit, useCarriers, useMemberNames, useSalesAccounts, useSetStatus, useShipment, useUpdateShipment } from '@/data/hooks';
import { ensureLabelLocal, isLabelDownloaded, offlineSupported, removeLabelLocal } from '@/data/localFiles';
import { goBack } from '@/ui/navigation';
import { Banner, Button, Card, Chip, ChipSelect, Field, SectionTitle, Thumb } from '@/ui/components';
import { useToast } from '@/ui/toast';
import { colors, space } from '@/ui/theme';

export default function ShipmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { backend, role, workspaceId } = useApp();
  const { shipment, isLoading } = useShipment(id);
  const accounts = useSalesAccounts();
  const carriers = useCarriers();
  const audit = useAudit(id);
  const nameOf = useMemberNames();
  const setStatus = useSetStatus();
  const update = useUpdateShipment();
  const client = useQueryClient();
  const toast = useToast();

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [carrierId, setCarrierId] = useState<string | null>(null);
  const [codeType, setCodeType] = useState<CodeType>('unknown');
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [downloadedOverride, setDownloaded] = useState<boolean | null>(null);
  const [downloading, setDownloading] = useState(false);

  if (!shipment) {
    return <Text style={{ padding: space(6), color: colors.muted }}>{isLoading ? 'Cargando…' : 'Envío no encontrado.'}</Text>;
  }
  const s = shipment;
  const downloaded = downloadedOverride ?? isLabelDownloaded(s);
  const canWrite = permissions.canWrite(role) && !s.syncPending;

  function startEdit() {
    setTitle(s.productTitleSnapshot);
    setAccountId(s.salesAccountId);
    setCarrierId(s.carrierId);
    setCodeType(s.detectedCodeType);
    setDue(s.dueAt ? s.dueAt.slice(0, 10) : '');
    setNotes(s.notes ?? '');
    setError(null);
    setEditing(true);
  }

  async function saveEdit() {
    const dueAt = parseDueDate(due);
    if (dueAt === 'invalid') return setError('Fecha no válida (AAAA-MM-DD)');
    if (!title.trim()) return setError('El título es obligatorio');
    if (!accountId) return setError('Elige el vendedor');
    const carrier = carriers.data.find((c) => c.id === carrierId);
    try {
      await update.mutateAsync({
        id: s.id,
        patch: {
          productTitleSnapshot: title.trim(),
          salesAccountId: accountId,
          carrierId: carrier?.id ?? null,
          carrierLabelSnapshot: carrier?.name ?? s.carrierLabelSnapshot,
          detectedCodeType: codeType,
          dueAt,
          notes: notes.trim() || null,
        },
      });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar (¿sin conexión?)');
    }
  }

  async function download() {
    setDownloading(true);
    try {
      await ensureLabelLocal(s, (k) => backend.fileUrl(k));
      setDownloaded(true);
    } catch {
      toast({ message: 'No se pudo descargar. Comprueba la conexión.' });
    } finally {
      setDownloading(false);
    }
  }

  async function toggleDeleted() {
    try {
      await backend.setShipmentDeleted(s.id, !s.deletedAt);
      client.invalidateQueries({ queryKey: qk.shipments(workspaceId ?? '') });
      client.invalidateQueries({ queryKey: ['audit', workspaceId] });
      if (!s.deletedAt) goBack();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Error' });
    }
  }

  const account = accounts.data.find((a) => a.id === s.salesAccountId);

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(16), maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      {s.deletedAt ? <Banner tone="danger" text="Este envío está en la papelera." /> : null}
      {s.syncPending ? <Banner text="Pendiente de sincronizar con el servidor." /> : null}

      <Card style={{ gap: space(3) }}>
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          <Thumb objectKey={s.productPhotoSnapshotKey} size={88} />
          <View style={{ flex: 1, gap: space(1) }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{s.productTitleSnapshot}</Text>
            <Text style={{ color: colors.muted }}>
              👤 {account?.displayName ?? 'Vendedor'} · {s.carrierLabelSnapshot}
            </Text>
            <View style={{ flexDirection: 'row', gap: space(1.5), flexWrap: 'wrap' }}>
              <Chip label={statusLabel[s.status]} tone={s.status === 'sent' ? 'success' : 'warning'} />
              <Chip label={codeTypeLabel[s.detectedCodeType]} />
            </View>
          </View>
        </View>
        <Text style={{ color: colors.muted }}>
          Subido por {nameOf(s.createdBy)} · {relativeTime(s.createdAt)}
          {s.sentAt ? `\nEnviado por ${nameOf(s.sentBy)} · ${new Date(s.sentAt).toLocaleString('es-ES')}` : ''}
          {s.dueAt ? `\nFecha límite: ${new Date(s.dueAt).toLocaleDateString('es-ES')}` : ''}
        </Text>
        {s.notes ? <Text style={{ color: colors.text }}>📝 {s.notes}</Text> : null}

        <Button large title="Abrir código" onPress={() => router.push(`/code/${s.id}`)} />
        {s.status === 'pending' ? (
          <Button
            title="Marcar enviado"
            variant="secondary"
            disabled={!permissions.canChangeStatus(role)}
            onPress={() => {
              setStatus(s, 'sent');
              toast({ message: 'Marcado como enviado', actionLabel: 'Deshacer', onAction: () => setStatus({ id: s.id, status: 'sent' }, 'pending') });
            }}
          />
        ) : (
          <Button title="Reabrir como pendiente" variant="secondary" disabled={!permissions.canChangeStatus(role)} onPress={() => setStatus(s, 'pending')} />
        )}
        {offlineSupported ? (
          downloaded ? (
            <Button
              variant="ghost"
              title="✓ Guardada en este dispositivo · Quitar"
              onPress={() => {
                removeLabelLocal(s);
                setDownloaded(false);
              }}
            />
          ) : (
            <Button variant="ghost" title="Guardar en este dispositivo" loading={downloading} onPress={download} />
          )
        ) : null}
      </Card>

      <SectionTitle>Datos</SectionTitle>
      {editing ? (
        <Card>
          {error ? <Banner tone="danger" text={error} /> : null}
          <Field label="Producto (título en este envío)" value={title} onChangeText={setTitle} />
          <ChipSelect label="Vendedor" value={accountId} onChange={setAccountId} options={accounts.data.filter((a) => !a.archivedAt || a.id === s.salesAccountId).map((a) => ({ value: a.id, label: a.displayName }))} />
          <ChipSelect label="Transportista" value={carrierId} onChange={setCarrierId} options={carriers.data.map((c) => ({ value: c.id, label: c.name }))} />
          <ChipSelect
            label="Tipo de código"
            value={codeType}
            onChange={(v) => setCodeType(v ?? 'unknown')}
            options={[
              { value: 'qr', label: 'QR' },
              { value: 'barcode', label: 'Barras' },
              { value: 'unknown', label: 'No sé' },
            ]}
          />
          <Field label="Fecha límite (AAAA-MM-DD)" value={due} onChangeText={setDue} autoCapitalize="none" />
          <Field label="Nota" value={notes} onChangeText={setNotes} multiline />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Button title="Guardar" onPress={saveEdit} loading={update.isPending} style={{ flex: 1 }} />
            <Button title="Cancelar" variant="ghost" onPress={() => setEditing(false)} />
          </View>
        </Card>
      ) : (
        <Card style={{ gap: space(2) }}>
          <Text style={{ color: colors.muted }}>Archivo: {s.labelFileName}</Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            La etiqueta original se conserva sin cambios. Editar aquí no modifica el producto del catálogo ni el código.
          </Text>
          <Button title="Editar datos" variant="secondary" disabled={!canWrite} onPress={startEdit} />
        </Card>
      )}

      <SectionTitle>Historial</SectionTitle>
      <Card style={{ gap: space(2.5) }}>
        {audit.isLoading ? <Text style={{ color: colors.muted }}>Cargando…</Text> : null}
        {audit.isError ? <Text style={{ color: colors.muted }}>Historial no disponible sin conexión.</Text> : null}
        {(audit.data ?? []).map((e) => (
          <Text key={e.id} style={{ color: colors.text }}>
            <Text style={{ fontWeight: '700' }}>{nameOf(e.actorUserId)}</Text> {auditActionLabel(e.action, e.metadata)}
            <Text style={{ color: colors.muted }}> · {new Date(e.occurredAt).toLocaleString('es-ES')}</Text>
          </Text>
        ))}
      </Card>

      {permissions.canDeleteShipments(role) && !s.syncPending ? (
        <Button
          variant="danger"
          title={s.deletedAt ? 'Restaurar de la papelera' : 'Mover a la papelera'}
          onPress={toggleDeleted}
          style={{ marginTop: space(6) }}
        />
      ) : null}
    </ScrollView>
  );
}
