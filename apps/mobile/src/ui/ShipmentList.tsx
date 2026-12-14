import React, { useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { filterShipments, permissions, relativeTime } from '../domain/rules';
import type { ShipmentStatus } from '../domain/types';
import { useApp } from '../data/AppProvider';
import { useCarriers, useMemberNames, useSalesAccounts, useSetStatus, useShipments, type ShipmentView } from '../data/hooks';
import { Banner, Chip, Empty, styles as ui } from './components';
import { ShipmentCard } from './ShipmentCard';
import { useToast } from './toast';
import { colors, space } from './theme';

export function ShipmentList({ status }: { status: ShipmentStatus }) {
  const { role, queueEntries, isOnline } = useApp();
  const shipments = useShipments();
  const accounts = useSalesAccounts();
  const carriers = useCarriers();
  const nameOf = useMemberNames();
  const setStatus = useSetStatus();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [carrier, setCarrier] = useState<string | null>(null);

  const list = useMemo(
    () =>
      filterShipments(shipments.data, {
        status,
        query,
        salesAccountId: accountId,
        carrierLabel: carrier,
        sort: status === 'pending' ? 'created_asc' : 'sent_desc',
      }) as ShipmentView[],
    [shipments.data, status, query, accountId, carrier],
  );

  const accountName = (id: string) => accounts.data.find((a) => a.id === id)?.displayName ?? 'Vendedor';
  const canChange = permissions.canChangeStatus(role);
  const failed = queueEntries.filter((e) => e.state === 'failed');
  const queued = queueEntries.filter((e) => e.state === 'queued');

  function markSent(s: ShipmentView) {
    setStatus(s, 'sent');
    toast({
      message: `«${s.productTitleSnapshot}» marcado como enviado`,
      actionLabel: 'Deshacer',
      onAction: () => setStatus({ id: s.id, status: 'sent' }, 'pending'),
    });
  }
  function reopen(s: ShipmentView) {
    setStatus(s, 'pending');
    toast({ message: 'Reabierto como pendiente', actionLabel: 'Deshacer', onAction: () => setStatus({ id: s.id, status: 'pending' }, 'sent') });
  }

  const header = (
    <View style={{ gap: space(3), marginBottom: space(3) }}>
      {!isOnline || shipments.fromCache ? (
        <Banner
          text={`Sin conexión. Mostrando datos guardados${shipments.syncedAt ? ` (${relativeTime(shipments.syncedAt)})` : ''}.`}
        />
      ) : null}
      {queued.length > 0 ? <Banner text={`${queued.length} cambio(s) pendiente(s) de sincronizar`} /> : null}
      {failed.length > 0 ? (
        <Banner tone="danger" text={`${failed.length} cambio(s) no se pudieron aplicar. Revísalos en Ajustes › Sincronización.`} />
      ) : null}
      {shipments.error && !shipments.data.length ? <Banner tone="danger" text="No se pudo cargar la lista." /> : null}

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar producto, nota o archivo…"
        placeholderTextColor={colors.muted}
        style={ui.input}
        accessibilityLabel="Buscar"
        clearButtonMode="while-editing"
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {accounts.data
          .filter((a) => !a.archivedAt)
          .map((a) => (
            <Chip key={a.id} label={`👤 ${a.displayName}`} selected={accountId === a.id} onPress={() => setAccountId(accountId === a.id ? null : a.id)} />
          ))}
        {carriers.data
          .filter((c) => !c.archivedAt)
          .map((c) => (
            <Chip key={c.id} label={c.name} selected={carrier === c.name} onPress={() => setCarrier(carrier === c.name ? null : c.name)} />
          ))}
      </ScrollView>
      <Text style={{ color: colors.muted, fontWeight: '600' }}>
        {list.length} {status === 'pending' ? 'pendiente' : 'enviado'}
        {list.length === 1 ? '' : 's'}
      </Text>
    </View>
  );

  return (
    <FlatList
      data={list}
      keyExtractor={(s) => s.id}
      contentContainerStyle={{ padding: space(4), gap: space(3), maxWidth: 720, width: '100%', alignSelf: 'center' }}
      ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={shipments.isRefetching} onRefresh={() => { shipments.refetch(); }} />}
      ListEmptyComponent={
        shipments.isLoading ? undefined : status === 'pending' ? (
          <Empty title="Nada pendiente" hint="Añade una etiqueta desde la pestaña Añadir." />
        ) : (
          <Empty title="Aún no hay envíos marcados" />
        )
      }
      renderItem={({ item }) => (
        <ShipmentCard
          s={item}
          accountName={accountName(item.salesAccountId)}
          uploaderName={nameOf(item.createdBy)}
          sentByName={item.sentBy ? nameOf(item.sentBy) : undefined}
          canChangeStatus={canChange}
          onMarkSent={status === 'pending' ? () => markSent(item) : undefined}
          onReopen={status === 'sent' ? () => reopen(item) : undefined}
        />
      )}
    />
  );
}
