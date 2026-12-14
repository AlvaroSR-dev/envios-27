import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { LocalFile, Product } from '@/domain/types';
import { permissions, relativeTime, statusLabel } from '@/domain/rules';
import { firstError, productSchema } from '@/domain/validation';
import { qk, useApp } from '@/data/AppProvider';
import { useProducts, useShipments } from '@/data/hooks';
import { prepareLabel } from '@/data/localFiles';
import { goBack } from '@/ui/navigation';
import { Banner, Button, Card, Field, SectionTitle, Thumb } from '@/ui/components';
import { pickImage } from '@/ui/filePickers';
import { colors, space } from '@/ui/theme';

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const products = useProducts();
  const product = products.data.find((p) => p.id === id) ?? null;
  if (id !== 'new' && !product) {
    return <Text style={{ padding: space(6), color: colors.muted }}>{products.isLoading ? 'Cargando…' : 'Producto no encontrado.'}</Text>;
  }
  return <ProductForm key={id} id={id} product={product} />;
}

function ProductForm({ id, product }: { id: string; product: Product | null }) {
  const isNew = id === 'new';
  const { backend, workspaceId, role } = useApp();
  const client = useQueryClient();
  const shipments = useShipments();

  const [title, setTitle] = useState(product?.title ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [notes, setNotes] = useState(product?.notes ?? '');
  const [photo, setPhoto] = useState<LocalFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canWrite = permissions.canWrite(role);

  async function choosePhoto(source: 'library' | 'camera') {
    try {
      const picked = await pickImage(source);
      if (!picked) return;
      const prepared = await prepareLabel(picked);
      if (!prepared.mimeType.startsWith('image/')) throw new Error('Debe ser una imagen');
      setPhoto(prepared);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error con la foto');
    }
  }

  async function save() {
    if (!workspaceId) return;
    const parsed = productSchema.safeParse({ title, sku: sku.trim() || null, notes: notes.trim() || null });
    const msg = firstError(parsed);
    if (msg || !parsed.success) return setError(msg);
    setBusy(true);
    setError(null);
    try {
      await backend.saveProduct(workspaceId, isNew ? null : id, parsed.data, photo);
      client.invalidateQueries({ queryKey: qk.products(workspaceId) });
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar (¿sin conexión?)');
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!product || !workspaceId) return;
    await backend.setProductArchived(product.id, !product.archivedAt);
    client.invalidateQueries({ queryKey: qk.products(workspaceId) });
    goBack();
  }

  const sales = shipments.data.filter((s) => s.productId === id && !s.deletedAt);

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(16), maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      {error ? <Banner tone="danger" text={error} /> : null}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginBottom: space(4) }}>
          <Thumb uri={photo?.uri} objectKey={product?.photoObjectKey} size={96} />
          <View style={{ gap: space(2), flex: 1 }}>
            <Button variant="secondary" title={photo || product?.photoObjectKey ? 'Cambiar foto' : 'Añadir foto'} disabled={!canWrite} onPress={() => choosePhoto('library')} />
            <Button variant="ghost" title="Usar cámara" disabled={!canWrite} onPress={() => choosePhoto('camera')} />
          </View>
        </View>
        <Field label="Título" value={title} onChangeText={setTitle} editable={canWrite} placeholder="Ej. Chaqueta vaquera azul T.M" />
        <Field label="SKU / referencia (opcional)" value={sku} onChangeText={setSku} editable={canWrite} />
        <Field label="Notas (opcional)" value={notes} onChangeText={setNotes} editable={canWrite} multiline />
        <Button large title={isNew ? 'Crear producto' : 'Guardar cambios'} onPress={save} loading={busy} disabled={!canWrite} />
        {!isNew ? (
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: space(3) }}>
            Los envíos ya creados conservan el nombre y la foto que tenían al venderse.
          </Text>
        ) : null}
      </Card>

      {!isNew ? (
        <>
          <Button title="Vender este producto" style={{ marginTop: space(4) }} disabled={!canWrite || !!product?.archivedAt} onPress={() => router.replace({ pathname: '/new-shipment', params: { productId: id } })} />
          <SectionTitle>Ventas ({sales.length})</SectionTitle>
          <Card style={{ gap: space(2) }}>
            {sales.length === 0 ? <Text style={{ color: colors.muted }}>Todavía no hay envíos de este producto.</Text> : null}
            {sales.map((s) => (
              <Text key={s.id} style={{ color: colors.primary }} onPress={() => router.push(`/shipment/${s.id}`)}>
                {statusLabel[s.status]} · {s.carrierLabelSnapshot} · {relativeTime(s.createdAt)}
              </Text>
            ))}
          </Card>
          <Button variant="danger" title={product?.archivedAt ? 'Desarchivar' : 'Archivar producto'} disabled={!canWrite} onPress={toggleArchive} style={{ marginTop: space(6) }} />
        </>
      ) : null}
    </ScrollView>
  );
}
