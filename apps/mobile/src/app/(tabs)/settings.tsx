import React, { useState } from 'react';
import { Alert, Platform, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { auditActionLabel, isAdminUsername, permissions, relativeTime } from '@/domain/rules';
import { nameSchema } from '@/domain/validation';
import { qk, useApp } from '@/data/AppProvider';
import { useAudit, useCarriers, useMemberNames, useMembers, useShipments } from '@/data/hooks';
import { ensureLabelLocal, isLabelDownloaded, offlineSupported } from '@/data/localFiles';
import { Banner, Button, Card, Chip, Field, SectionTitle } from '@/ui/components';
import { useToast } from '@/ui/toast';
import { colors, space } from '@/ui/theme';

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(message)) onYes();
    return;
  }
  Alert.alert('Confirmar', message, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Sí', style: 'destructive', onPress: onYes },
  ]);
}

const row = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(2), paddingVertical: space(1.5) } as const;

export default function SettingsScreen() {
  const { backend, user, role, workspaceId, signOut, queueEntries, queue, memberships } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const members = useMembers();
  const carriers = useCarriers();
  const shipments = useShipments();
  const audit = useAudit();
  const nameOf = useMemberNames();

  const [newCarrier, setNewCarrier] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<string | null>(null);

  const ws = workspaceId ?? '';
  const isOwner = permissions.canManageMembers(role);
  const wsName = memberships?.find((m) => m.workspace.id === ws)?.workspace.name;
  const pending = useQuery({
    queryKey: ['pending-users', ws],
    queryFn: () => backend.listPendingUsers(ws),
    enabled: isOwner && !!ws,
    refetchInterval: 15_000,
  });

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Error' });
    } finally {
      setBusy(null);
    }
  }

  async function downloadAllPending() {
    const pending = shipments.data.filter((s) => s.status === 'pending' && !s.syncPending && !isLabelDownloaded(s));
    let done = 0;
    for (const s of pending) {
      setDownloadProgress(`${done}/${pending.length}`);
      try {
        await ensureLabelLocal(s, (k) => backend.fileUrl(k));
        done++;
      } catch {
        break;
      }
    }
    setDownloadProgress(null);
    toast({ message: `${done} de ${pending.length} etiquetas guardadas en el dispositivo` });
    client.invalidateQueries({ queryKey: qk.shipments(ws) });
  }

  const trash = shipments.data.filter((s) => s.deletedAt);

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(16), maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      {backend.kind === 'demo' ? <Banner text="Modo demostración (datos solo en este dispositivo)." /> : null}

      <SectionTitle>Tu perfil</SectionTitle>
      <Card style={{ gap: space(2) }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{user?.displayName}</Text>
        <Text style={{ color: colors.muted }}>
          @{user?.username} · {role === 'owner' ? 'Propietario' : role === 'viewer' ? 'Solo lectura' : 'Miembro'} de «{wsName}»
        </Text>
        {isAdminUsername(user?.username) || (memberships?.length ?? 0) > 1 ? (
          <Button variant="secondary" title="Cambiar de espacio" onPress={() => router.push('/workspace')} />
        ) : null}
        <Button
          variant="danger"
          title="Cerrar sesión"
          onPress={() => confirm('Se borrarán de este dispositivo las etiquetas descargadas, la caché y los cambios sin sincronizar.', signOut)}
        />
      </Card>

      <SectionTitle>Miembros</SectionTitle>
      <Card>
        {members.data.map((m) => (
          <View key={m.userId} style={row}>
            <Text style={{ color: m.disabledAt ? colors.muted : colors.text, flex: 1 }}>
              {m.displayName}
              {m.userId === user?.id ? ' (tú)' : ''}
            </Text>
            <Chip label={m.disabledAt ? 'Retirado' : m.role === 'owner' ? 'Propietario' : m.role === 'viewer' ? 'Lectura' : 'Miembro'} />
            {isOwner && m.role !== 'owner' && !m.disabledAt ? (
              <Button
                variant="ghost"
                title="Retirar"
                onPress={() =>
                  confirm(`¿Retirar a ${m.displayName}? Perderá el acceso a envíos y archivos del espacio.`, () =>
                    run('rm', async () => {
                      await backend.removeMember(ws, m.userId);
                      client.invalidateQueries({ queryKey: qk.members(ws) });
                      client.invalidateQueries({ queryKey: ['pending-users', ws] });
                    }),
                  )
                }
              />
            ) : null}
          </View>
        ))}
      </Card>

      {isOwner ? (
        <>
          <SectionTitle>Solicitudes de acceso</SectionTitle>
          <Card>
            {(pending.data ?? []).length === 0 ? (
              <Text style={{ color: colors.muted }}>
                No hay solicitudes. Cuando alguien cree su usuario en la app, aparecerá aquí para que le des acceso. Cada usuario es también un vendedor.
              </Text>
            ) : null}
            {(pending.data ?? []).map((p) => (
              <View key={p.userId} style={row}>
                <Text style={{ flex: 1, color: colors.text }}>
                  {p.username} <Text style={{ color: colors.muted }}>· creado {relativeTime(p.createdAt)}</Text>
                </Text>
                <Button
                  title="Dar acceso"
                  loading={busy === `ok-${p.userId}`}
                  onPress={() =>
                    run(`ok-${p.userId}`, async () => {
                      await backend.approveUser(ws, p.userId);
                      client.invalidateQueries({ queryKey: ['pending-users', ws] });
                      client.invalidateQueries({ queryKey: qk.members(ws) });
                      toast({ message: `${p.username} ya puede entrar` });
                    })
                  }
                />
              </View>
            ))}
            {pending.isError ? <Text style={{ color: colors.muted }}>No disponible sin conexión.</Text> : null}
          </Card>
        </>
      ) : null}

      <SectionTitle>Transportistas</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginBottom: space(3) }}>
          {carriers.data.map((c) => (
            <Chip key={c.id} label={c.name} />
          ))}
        </View>
        {permissions.canWrite(role) ? (
          <>
            <Field label="Otro transportista" value={newCarrier} onChangeText={setNewCarrier} placeholder="Ej. SEUR" />
            <Button
              variant="secondary"
              title="Añadir transportista"
              disabled={!nameSchema.safeParse(newCarrier).success}
              loading={busy === 'car'}
              onPress={() =>
                run('car', async () => {
                  await backend.createCarrier(ws, newCarrier.trim());
                  setNewCarrier('');
                  client.invalidateQueries({ queryKey: qk.carriers(ws) });
                })
              }
            />
          </>
        ) : null}
      </Card>

      <SectionTitle>Sincronización</SectionTitle>
      <Card style={{ gap: space(2) }}>
        <Text style={{ color: colors.text }}>
          {queueEntries.length === 0 ? 'Todo sincronizado.' : `${queueEntries.length} cambio(s) en cola.`}
          {shipments.syncedAt ? ` Última sincronización ${relativeTime(shipments.syncedAt)}.` : ''}
        </Text>
        {queueEntries.map((e) => (
          <View key={e.id} style={[row, { alignItems: 'flex-start' }]}>
            <Text style={{ flex: 1, color: e.state === 'failed' ? colors.danger : colors.text }}>
              {e.mutation.kind === 'createShipment' ? `Alta: ${e.mutation.draft.productTitle}` : `Estado → ${e.mutation.to}`}
              {e.lastError ? `\n${e.lastError}` : ''}
            </Text>
            <Button variant="ghost" title="Reintentar" onPress={() => queue.retry(e.id)} />
            <Button variant="ghost" title="Descartar" onPress={() => confirm('¿Descartar este cambio local?', () => queue.discard(e.id))} />
          </View>
        ))}
        <Button variant="secondary" title="Sincronizar ahora" onPress={() => { queue.flush(); client.invalidateQueries(); }} />
        {offlineSupported ? (
          <Button
            variant="secondary"
            title={downloadProgress ? `Descargando ${downloadProgress}…` : 'Descargar todas las pendientes (usar con Wi-Fi)'}
            disabled={!!downloadProgress}
            onPress={downloadAllPending}
          />
        ) : (
          <Text style={{ color: colors.muted, fontSize: 12 }}>En la versión web las etiquetas no se guardan para uso offline.</Text>
        )}
      </Card>

      {isOwner ? (
        <>
          <SectionTitle>Papelera</SectionTitle>
          <Card style={{ gap: space(2) }}>
            {trash.length === 0 ? <Text style={{ color: colors.muted }}>Vacía.</Text> : null}
            {trash.map((s) => (
              <Text key={s.id} style={{ color: colors.primary }} onPress={() => router.push(`/shipment/${s.id}`)}>
                {s.productTitleSnapshot} · borrado {relativeTime(s.deletedAt!)}
              </Text>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>Actividad reciente</SectionTitle>
      <Card style={{ gap: space(2) }}>
        {(audit.data ?? []).slice(0, 15).map((e) => (
          <Text key={e.id} style={{ color: colors.text }}>
            <Text style={{ fontWeight: '700' }}>{nameOf(e.actorUserId)}</Text> {auditActionLabel(e.action, e.metadata)} ({e.entityType === 'shipments' ? 'envío' : e.entityType === 'products' ? 'producto' : 'ajustes'})
            <Text style={{ color: colors.muted }}> · {relativeTime(e.occurredAt)}</Text>
          </Text>
        ))}
        {audit.isError ? <Text style={{ color: colors.muted }}>No disponible sin conexión.</Text> : null}
      </Card>

      <SectionTitle>Privacidad</SectionTitle>
      <Card>
        <Text style={{ color: colors.muted, lineHeight: 20 }}>
          Las etiquetas, fotos y nombres de producto se comparten con los miembros de este espacio. Las capturas pueden incluir datos del
          comprador: la app no los extrae ni los guarda en campos aparte. Los archivos se almacenan en un almacenamiento privado y se
          sirven con enlaces temporales. No se envían códigos ni datos personales a analítica.
        </Text>
      </Card>
    </ScrollView>
  );
}
