import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { normalizeText, permissions } from '@/domain/rules';
import { useApp } from '@/data/AppProvider';
import { useProducts, useShipments } from '@/data/hooks';
import { Button, Chip, Empty, Thumb, styles as ui } from '@/ui/components';
import { colors, radius, space } from '@/ui/theme';

export default function CatalogScreen() {
  const { role } = useApp();
  const products = useProducts();
  const shipments = useShipments();
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const canWrite = permissions.canWrite(role);

  const list = useMemo(() => {
    const q = normalizeText(query);
    return products.data
      .filter((p) => (showArchived ? !!p.archivedAt : !p.archivedAt))
      .filter((p) => !q || normalizeText(p.title).includes(q) || normalizeText(p.sku ?? '').includes(q))
      .sort((a, b) => a.title.localeCompare(b.title, 'es'));
  }, [products.data, query, showArchived]);

  const salesCount = (id: string) => shipments.data.filter((s) => s.productId === id && !s.deletedAt).length;

  return (
    <FlatList
      data={list}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ padding: space(4), gap: space(2.5), maxWidth: 720, width: '100%', alignSelf: 'center' }}
      ListHeaderComponent={
        <View style={{ gap: space(3), marginBottom: space(2) }}>
          <Button title="＋ Nuevo producto" disabled={!canWrite} onPress={() => router.push('/product/new')} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Buscar en el catálogo…" placeholderTextColor={colors.muted} style={ui.input} />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Chip label="Activos" selected={!showArchived} onPress={() => setShowArchived(false)} />
            <Chip label="Archivados" selected={showArchived} onPress={() => setShowArchived(true)} />
          </View>
        </View>
      }
      ListEmptyComponent={products.isLoading ? undefined : <Empty title="Catálogo vacío" hint="Prepara tus productos con nombre y foto para asociar etiquetas más rápido." />}
      renderItem={({ item }) => {
        const n = salesCount(item.id);
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space(3),
              backgroundColor: colors.card,
              padding: space(3),
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), flex: 1 }} onPress={() => router.push(`/product/${item.id}`)}>
              <Thumb objectKey={item.photoObjectKey} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>
                  {item.sku ? `SKU ${item.sku} · ` : ''}
                  {n === 0 ? 'Sin ventas' : `${n} venta${n > 1 ? 's' : ''}`}
                </Text>
              </View>
            </Pressable>
            {!item.archivedAt ? (
              <Button title="Vender" disabled={!canWrite} onPress={() => router.push({ pathname: '/new-shipment', params: { productId: item.id } })} />
            ) : null}
          </View>
        );
      }}
    />
  );
}
