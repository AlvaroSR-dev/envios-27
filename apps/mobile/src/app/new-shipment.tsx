// Alta de envío en tres pasos:
//   1. ¿Qué producto has vendido? (catálogo, opcional)
//   2. Captura de la etiqueta → se leen solos transportista, título y validez
//   3. Revisar datos y guardar
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { Carrier, CodeType, LocalFile, Product } from '@/domain/types';
import { findDuplicates, normalizeText, permissions } from '@/domain/rules';
import { bestProductMatch, parseLabelText, type LabelScan } from '@/domain/labelScan';
import { firstError, parseDueDate, productSchema, shipmentDraftSchema } from '@/domain/validation';
import { qk, useApp } from '@/data/AppProvider';
import { useCarriers, useCreateShipment, useProducts, useSalesAccounts, useShipments } from '@/data/hooks';
import { prepareLabel } from '@/data/localFiles';
import { recognizeText } from '@/data/ocr';
import { goBack } from '@/ui/navigation';
import { Banner, Button, Card, ChipSelect, Field, SectionTitle, Thumb } from '@/ui/components';
import { pickDocument, pickImage } from '@/ui/filePickers';
import { useToast } from '@/ui/toast';
import { colors, radius, space } from '@/ui/theme';

type PreparedFile = LocalFile & { sha256: string };
type ScanState = { kind: 'idle' } | { kind: 'reading' } | { kind: 'done'; scan: LabelScan } | { kind: 'failed' };

function findCarrier(carriers: Carrier[], name: string | null): Carrier | null {
  if (!name) return null;
  const n = normalizeText(name);
  return (
    carriers.find((c) => normalizeText(c.name) === n || c.aliases.some((a) => normalizeText(a) === n)) ??
    carriers.find((c) => normalizeText(c.name) === 'otros') ??
    null
  );
}

const isoToDay = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

export default function NewShipment() {
  const params = useLocalSearchParams<{ productId?: string }>();
  const { backend, workspaceId, role, user } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const sellers = useSalesAccounts();
  const carriers = useCarriers();
  const products = useProducts();
  const shipments = useShipments();
  const createShipment = useCreateShipment();

  const [productId, setProductId] = useState<string | null>(params.productId ?? null);
  const [label, setLabel] = useState<PreparedFile | null>(null);
  const [scan, setScan] = useState<ScanState>({ kind: 'idle' });
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [carrierId, setCarrierId] = useState<string | null>(null);
  const [codeType, setCodeType] = useState<CodeType>('unknown');
  const [title, setTitle] = useState('');
  const [saveToCatalog, setSaveToCatalog] = useState(true);
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const scanId = useRef(0);

  const activeSellers = sellers.data.filter((a) => !a.archivedAt);
  const activeCarriers = carriers.data.filter((c) => !c.archivedAt);
  const activeProducts = products.data.filter((p) => !p.archivedAt);
  const selectedProduct = activeProducts.find((p) => p.id === productId) ?? null;
  const mySeller = activeSellers.find((a) => a.userId === user?.id) ?? (activeSellers.length === 1 ? activeSellers[0] : null);
  const effectiveSellerId = sellerId ?? mySeller?.id ?? null;
  const duplicates = label ? findDuplicates(shipments.data, label.sha256) : [];

  async function readLabel(file: PreparedFile) {
    const id = ++scanId.current;
    if (!file.mimeType.startsWith('image/')) {
      setScan({ kind: 'failed' });
      return;
    }
    setScan({ kind: 'reading' });
    const lines = await recognizeText(file.uri);
    if (id !== scanId.current) return; // se cambió de archivo mientras leía
    if (!lines) {
      setScan({ kind: 'failed' });
      return;
    }
    const result = parseLabelText(lines);
    setScan({ kind: 'done', scan: result });
    // Cada captura nueva sustituye lo leído de la anterior
    setCarrierId(findCarrier(activeCarriers, result.carrier)?.id ?? null);
    setCodeType(result.codeType);
    setDue(isoToDay(result.dueAt));
    if (result.title) {
      setTitle(result.title);
      // Si no se eligió producto, se intenta reconocer en el catálogo
      if (!productId) {
        const match = bestProductMatch<Product>(result.title, activeProducts);
        if (match) setProductId(match.id);
      }
    }
  }

  async function chooseLabel(kind: 'doc' | 'library' | 'camera') {
    setError(null);
    try {
      const picked = kind === 'doc' ? await pickDocument() : await pickImage(kind);
      if (!picked) return;
      const prepared = await prepareLabel(picked);
      setLabel(prepared);
      readLabel(prepared);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo');
    }
  }

  async function save() {
    setError(null);
    if (!workspaceId) return;
    if (!label) return setError('Añade la captura de la etiqueta.');
    const dueAt = parseDueDate(due);
    if (dueAt === 'invalid') return setError('Fecha límite no válida. Usa AAAA-MM-DD.');
    const carrier = activeCarriers.find((c) => c.id === carrierId);
    const productTitle = selectedProduct?.title ?? title.trim();

    const parsed = shipmentDraftSchema.safeParse({
      salesAccountId: effectiveSellerId ?? '',
      carrierId: carrier?.id ?? null,
      carrierLabel: carrier?.name ?? '',
      productId: selectedProduct?.id ?? null,
      productTitle,
      codeType,
      dueAt,
      notes: notes.trim() || null,
    });
    const msg = firstError(parsed);
    if (msg || !parsed.success) return setError(msg);

    setBusy(true);
    try {
      const draft = { ...parsed.data };
      let photoKey = selectedProduct?.photoObjectKey ?? null;
      // Producto nuevo → catálogo (necesita conexión). Sin red se guarda solo el nombre en el envío.
      if (!selectedProduct && saveToCatalog) {
        try {
          const p = await backend.saveProduct(workspaceId, null, productSchema.parse({ title: productTitle, sku: null, notes: null }), null);
          draft.productId = p.id;
          photoKey = p.photoObjectKey;
          client.invalidateQueries({ queryKey: qk.products(workspaceId) });
        } catch {
          toast({ message: 'Sin conexión: el producto no se añadió al catálogo, pero el envío se guardará.' });
        }
      }
      await createShipment(draft, label, photoKey);
      toast({ message: 'Etiqueta guardada como pendiente' });
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  if (!permissions.canWrite(role)) return <Banner tone="danger" text="Tu rol es de solo lectura." />;

  const detected = scan.kind === 'done' ? scan.scan : null;

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(16), maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      {error ? <Banner tone="danger" text={error} /> : null}

      <SectionTitle>1 · ¿Qué producto has vendido?</SectionTitle>
      <Card style={{ gap: space(1) }}>
        {activeProducts.length === 0 ? (
          <Text style={{ color: colors.muted }}>El catálogo está vacío. Sube la captura y el nombre se leerá solo.</Text>
        ) : (
          <>
            {activeProducts.map((p) => {
              const on = p.id === productId;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setProductId(on ? null : p.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space(3),
                    padding: space(2),
                    borderRadius: radius.sm,
                    borderWidth: 2,
                    borderColor: on ? colors.primary : 'transparent',
                    backgroundColor: on ? colors.bg : 'transparent',
                  }}
                >
                  <Thumb objectKey={p.photoObjectKey} size={44} />
                  <Text style={{ flex: 1, color: colors.text, fontWeight: on ? '700' : '400' }}>{p.title}</Text>
                  {on ? <Text style={{ color: colors.primary, fontWeight: '800' }}>✓</Text> : null}
                </Pressable>
              );
            })}
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: space(1) }}>
              Opcional: si no eliges ninguno, se usa el nombre que aparece en la captura.
            </Text>
          </>
        )}
      </Card>

      <SectionTitle>2 · Captura de la etiqueta</SectionTitle>
      <Card style={{ gap: space(3) }}>
        {label ? (
          <View style={{ flexDirection: 'row', gap: space(3), alignItems: 'center' }}>
            {label.mimeType.startsWith('image/') ? (
              <Image source={{ uri: label.uri }} style={{ width: 64, height: 120, borderRadius: radius.sm, backgroundColor: colors.bg }} resizeMode="contain" />
            ) : (
              <View style={{ width: 64, height: 120, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontWeight: '800', color: colors.danger }}>PDF</Text>
              </View>
            )}
            <View style={{ flex: 1, gap: space(1) }}>
              {scan.kind === 'reading' ? (
                <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={{ color: colors.text }}>Leyendo la captura…</Text>
                </View>
              ) : detected && (detected.carrier || detected.title) ? (
                <Text style={{ color: colors.success, fontWeight: '700' }}>
                  ✓ Datos leídos de la captura{detected.carrier ? ` · ${detected.carrier}` : ''}
                </Text>
              ) : scan.kind !== 'idle' ? (
                <Text style={{ color: colors.muted }}>No se pudieron leer los datos: rellénalos abajo.</Text>
              ) : null}
              <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>
                {label.name} · se guarda tal cual
              </Text>
            </View>
            <Button
              variant="ghost"
              title="Cambiar"
              onPress={() => {
                scanId.current++;
                setLabel(null);
                setScan({ kind: 'idle' });
              }}
            />
          </View>
        ) : (
          <View style={{ gap: space(2) }}>
            <Button large title="Subir captura" onPress={() => chooseLabel('library')} />
            <Button variant="secondary" title="Otro archivo (imagen o PDF)" onPress={() => chooseLabel('doc')} />
          </View>
        )}
        {duplicates.length > 0 ? (
          <Banner text={`Esta misma etiqueta ya está registrada (${duplicates.map((d) => d.productTitleSnapshot).join(', ')}).`} />
        ) : null}
      </Card>

      {label ? (
        <>
          <SectionTitle>3 · Datos</SectionTitle>
          <Card>
            {selectedProduct ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginBottom: space(3) }}>
                <Thumb objectKey={selectedProduct.photoObjectKey} />
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.text }}>{selectedProduct.title}</Text>
              </View>
            ) : (
              <>
                <Field label="Producto" value={title} onChangeText={setTitle} placeholder={scan.kind === 'reading' ? 'Leyendo…' : 'Nombre del artículo'} />
                {title.trim() ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space(3) }}>
                    <Text style={{ color: colors.text, flex: 1 }}>Guardar en el catálogo</Text>
                    <Switch value={saveToCatalog} onValueChange={setSaveToCatalog} />
                  </View>
                ) : null}
              </>
            )}
            <ChipSelect label="Transportista" value={carrierId} onChange={setCarrierId} options={activeCarriers.map((c) => ({ value: c.id, label: c.name }))} />
            {activeSellers.length > 1 ? (
              <ChipSelect label="Vendedor" value={effectiveSellerId} onChange={setSellerId} options={activeSellers.map((a) => ({ value: a.id, label: a.displayName }))} />
            ) : null}
            <Field label="Fecha límite (AAAA-MM-DD)" value={due} onChangeText={setDue} placeholder="Opcional" autoCapitalize="none" />
            <Field label="Nota" value={notes} onChangeText={setNotes} placeholder="Opcional" />
          </Card>

          <View style={{ height: space(4) }} />
          <Button large title="Guardar como pendiente" onPress={save} loading={busy} disabled={scan.kind === 'reading'} />
        </>
      ) : null}
    </ScrollView>
  );
}
