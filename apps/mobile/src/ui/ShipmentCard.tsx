import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { codeTypeLabel, isOverdue, relativeTime } from '../domain/rules';
import type { ShipmentView } from '../data/hooks';
import { isLabelDownloaded, offlineSupported } from '../data/localFiles';
import { Button, Chip, Thumb } from './components';
import { colors, radius, space } from './theme';

export function ShipmentCard({
  s,
  accountName,
  uploaderName,
  sentByName,
  onMarkSent,
  onReopen,
  canChangeStatus,
}: {
  s: ShipmentView;
  accountName: string;
  uploaderName: string;
  sentByName?: string;
  onMarkSent?: () => void;
  onReopen?: () => void;
  canChangeStatus: boolean;
}) {
  const downloaded = offlineSupported && (isLabelDownloaded(s) || !!s.localLabelUri);
  const overdue = isOverdue(s);

  return (
    <View style={st.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Detalles de ${s.productTitleSnapshot}`}
        onPress={() => router.push(`/shipment/${s.id}`)}
        style={st.row}
      >
        <Thumb objectKey={s.productPhotoSnapshotKey} size={64} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={st.title} numberOfLines={2}>
            {s.productTitleSnapshot}
          </Text>
          <Text style={st.meta} numberOfLines={1}>
            👤 {accountName} · <Text style={{ fontWeight: '700', color: colors.text }}>{s.carrierLabelSnapshot}</Text>
          </Text>
          <Text style={st.sub} numberOfLines={1}>
            {s.status === 'sent' && s.sentAt
              ? `Enviado por ${sentByName ?? '—'} · ${relativeTime(s.sentAt)}`
              : `Subido por ${uploaderName} · ${relativeTime(s.createdAt)}`}
          </Text>
          <View style={st.chips}>
            <Chip label={codeTypeLabel[s.detectedCodeType]} />
            {s.dueAt ? (
              <Chip
                label={`Límite ${new Date(s.dueAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`}
                tone={overdue ? 'danger' : 'neutral'}
              />
            ) : null}
            {s.syncPending ? <Chip label="Pendiente de sincronizar" tone="warning" /> : null}
            {offlineSupported ? <Chip label={downloaded ? 'Disponible offline' : 'No descargado'} tone={downloaded ? 'success' : 'neutral'} /> : null}
          </View>
        </View>
      </Pressable>

      <View style={st.actions}>
        <Button
          large
          title={s.detectedCodeType === 'barcode' ? 'Abrir código de barras' : s.detectedCodeType === 'qr' ? 'Abrir QR' : 'Abrir código'}
          onPress={() => router.push(`/code/${s.id}`)}
          style={{ flex: 1 }}
        />
        {s.status === 'pending' && onMarkSent ? (
          <Button title="Marcar enviado" variant="secondary" onPress={onMarkSent} disabled={!canChangeStatus} style={{ minHeight: 56 }} />
        ) : null}
        {s.status === 'sent' && onReopen ? (
          <Button title="Reabrir" variant="ghost" onPress={onReopen} disabled={!canChangeStatus} style={{ minHeight: 56 }} />
        ) : null}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space(3.5),
    borderWidth: 1,
    borderColor: colors.border,
    gap: space(3),
  },
  row: { flexDirection: 'row', gap: space(3) },
  title: { fontSize: 17, fontWeight: '700', color: colors.text },
  meta: { fontSize: 14, color: colors.muted },
  sub: { fontSize: 13, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1.5), marginTop: 2 },
  actions: { flexDirection: 'row', gap: space(2), alignItems: 'stretch' },
});
