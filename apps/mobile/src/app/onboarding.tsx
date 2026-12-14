import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useApp } from '@/data/AppProvider';
import { ADMIN_USERNAME, isAdminUsername } from '@/domain/rules';
import { Banner, Button, Card, Field, SectionTitle } from '@/ui/components';
import { colors, space } from '@/ui/theme';

export default function Onboarding() {
  const { backend, user, refreshMemberships, setWorkspaceId, signOut } = useApp();
  const isAdmin = isAdminUsername(user?.username);
  const [name, setName] = useState('Familia');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quien espera acceso entra solo en cuanto admin se lo da.
  useEffect(() => {
    if (isAdmin) return;
    const t = setInterval(() => {
      refreshMemberships().catch(() => {});
    }, 10_000);
    return () => clearInterval(t);
  }, [isAdmin, refreshMemberships]);

  async function createSpace() {
    setError(null);
    setBusy(true);
    try {
      const ws = await backend.createWorkspace(name.trim() || 'Familia');
      await refreshMemberships();
      setWorkspaceId(ws.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  async function checkAgain() {
    setBusy(true);
    try {
      await refreshMemberships();
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space(5), maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>Hola, {user?.displayName}</Text>
      {error ? <Banner tone="danger" text={error} /> : null}

      {isAdmin ? (
        <>
          <Text style={{ color: colors.muted, marginTop: space(2), fontSize: 15 }}>
            Eres el administrador. Crea el espacio compartido; después, cuando las otras personas creen su usuario, dales acceso desde
            Ajustes.
          </Text>
          <SectionTitle>Crear el espacio</SectionTitle>
          <Card>
            <Field label="Nombre del espacio" value={name} onChangeText={setName} />
            <Button title="Crear espacio" onPress={createSpace} loading={busy} />
          </Card>
        </>
      ) : (
        <>
          <SectionTitle>Esperando acceso</SectionTitle>
          <Card style={{ gap: space(3) }}>
            <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>
              Tu usuario ya está creado. Pide al usuario «{ADMIN_USERNAME}» que te dé acceso en Ajustes → Solicitudes de acceso. Esta
              pantalla se actualizará sola.
            </Text>
            <Button title="Comprobar ahora" variant="secondary" onPress={checkAgain} loading={busy} />
          </Card>
        </>
      )}

      <Button variant="ghost" title="Cerrar sesión" onPress={signOut} style={{ marginTop: space(6) }} />
    </ScrollView>
  );
}
