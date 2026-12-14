// Vista de código a pantalla completa: muestra el ORIGINAL íntegro, sin recortar
// ni recomprimir. Mantiene la pantalla activa y sube el brillo temporalmente.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Brightness from 'expo-brightness';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import { useApp } from '@/data/AppProvider';
import { useSetStatus, useShipment } from '@/data/hooks';
import { ensureLabelLocal, isLabelDownloaded, offlineSupported } from '@/data/localFiles';
import { permissions } from '@/domain/rules';
import { useToast } from '@/ui/toast';
import { colors, space } from '@/ui/theme';

/** Pantalla activa; tolerante a navegadores que deniegan el wake lock. */
function useSafeKeepAwake() {
  useEffect(() => {
    const tag = 'code-viewer';
    let active = false;
    activateKeepAwakeAsync(tag).then(
      () => {
        active = true;
      },
      () => undefined,
    );
    return () => {
      if (active) Promise.resolve(deactivateKeepAwake(tag)).catch(() => undefined);
    };
  }, []);
}

function useMaxBrightness() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let previous: number | null = null;
    let cancelled = false;
    (async () => {
      try {
        previous = await Brightness.getBrightnessAsync();
        if (!cancelled) await Brightness.setBrightnessAsync(1);
      } catch {
        // sin soporte: ignorar
      }
    })();
    return () => {
      cancelled = true;
      if (previous !== null) Brightness.setBrightnessAsync(previous).catch(() => undefined);
    };
  }, []);
}

export default function CodeViewer() {
  useSafeKeepAwake();
  useMaxBrightness();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { backend, role } = useApp();
  const { shipment, isLoading } = useShipment(id);
  const setStatus = useSetStatus();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (!shipment) return;
    let alive = true;
    (async () => {
      try {
        const u = shipment.localLabelUri ?? (await ensureLabelLocal(shipment, (k) => backend.fileUrl(k)));
        if (!alive) return;
        setUri(u);
        setDownloaded(offlineSupported && (isLabelDownloaded(shipment) || !!shipment.localLabelUri));
      } catch {
        if (alive) setError('No se pudo abrir la etiqueta. Sin conexión solo se pueden abrir las etiquetas descargadas antes.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [shipment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const isPdf = shipment?.labelMimeType === 'application/pdf';

  let body: React.ReactNode = <ActivityIndicator size="large" color={colors.primary} />;
  if (error) body = <Text style={s.err}>{error}</Text>;
  else if (!isLoading && !shipment) body = <Text style={s.err}>Envío no encontrado.</Text>;
  else if (uri && isPdf) {
    if (Platform.OS === 'web') {
      body = React.createElement('iframe', { src: uri, title: 'Etiqueta PDF', style: { width: '100%', height: '100%', border: 0, background: '#fff' } });
    } else if (Platform.OS === 'ios') {
      body = <WebView source={{ uri }} originWhitelist={['*']} allowFileAccess style={{ flex: 1, width }} />;
    } else {
      body = (
        <View style={{ padding: space(6), gap: space(4), alignItems: 'center' }}>
          <Text style={s.err}>Android no muestra PDF dentro de la app. Ábrelo con el visor del sistema (funciona sin conexión si ya está descargado).</Text>
          <Pressable style={s.bigBtn} onPress={() => Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Abrir etiqueta' })}>
            <Text style={s.bigBtnText}>Abrir PDF</Text>
          </Pressable>
        </View>
      );
    }
  } else if (uri) {
    // Siempre ajustada a la pantalla, sin ampliar.
    body = (
      <Image
        source={{ uri }}
        style={{ width, height: height - insets.top - insets.bottom - 140 }}
        resizeMode="contain"
        accessibilityLabel={`Etiqueta de ${shipment?.productTitleSnapshot ?? 'envío'}`}
      />
    );
  }

  return (
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={s.top}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Cerrar" hitSlop={12}>
          <Text style={s.topBtn}>✕ Cerrar</Text>
        </Pressable>
        <View style={{ flex: 1, paddingHorizontal: space(2) }}>
          <Text style={s.title} numberOfLines={1}>
            {shipment?.productTitleSnapshot}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {shipment?.carrierLabelSnapshot}
            {offlineSupported ? (downloaded ? ' · Guardada en este dispositivo' : '') : ''}
          </Text>
        </View>
      </View>

      <View style={s.body}>{body}</View>

      {shipment && shipment.status === 'pending' && permissions.canChangeStatus(role) ? (
        <View style={s.bottom}>
          <Pressable
            style={s.bigBtn}
            accessibilityRole="button"
            onPress={() => {
              setStatus(shipment, 'sent');
              toast({
                message: 'Marcado como enviado',
                actionLabel: 'Deshacer',
                onAction: () => setStatus({ id: shipment.id, status: 'sent' }, 'pending'),
              });
              close();
            }}
          >
            <Text style={s.bigBtnText}>Marcar enviado</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: space(3), borderBottomWidth: 1, borderColor: colors.border },
  topBtn: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  title: { fontSize: 16, fontWeight: '700', color: colors.text, textAlign: 'center' },
  sub: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  err: { color: colors.text, textAlign: 'center', padding: space(6), fontSize: 15 },
  bottom: { padding: space(3), borderTopWidth: 1, borderColor: colors.border },
  bigBtn: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(6) },
  bigBtnText: { color: '#fff', fontSize: 17, fontWeight: '700' },
});
