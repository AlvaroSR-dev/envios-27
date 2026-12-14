import React, { useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { useApp } from '@/data/AppProvider';
import { isAdminUsername } from '@/domain/rules';
import { goBack } from '@/ui/navigation';
import { Banner, Button, Card, Field, SectionTitle } from '@/ui/components';
import { colors, space } from '@/ui/theme';

export default function WorkspaceSwitcher() {
  const { memberships, workspaceId, setWorkspaceId, backend, refreshMemberships, user } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<{ id: string }>) {
    setError(null);
    try {
      const ws = await fn();
      await refreshMemberships();
      setWorkspaceId(ws.id);
      goBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      {error ? <Banner tone="danger" text={error} /> : null}
      <SectionTitle>Tus espacios</SectionTitle>
      <Card style={{ gap: space(1) }}>
        {(memberships ?? []).map((m) => (
          <Pressable
            key={m.workspace.id}
            accessibilityRole="button"
            onPress={() => {
              setWorkspaceId(m.workspace.id);
              goBack();
            }}
            style={{ paddingVertical: space(3) }}
          >
            <Text style={{ fontSize: 16, fontWeight: m.workspace.id === workspaceId ? '800' : '500', color: colors.text }}>
              {m.workspace.id === workspaceId ? '● ' : '○ '}
              {m.workspace.name}
              <Text style={{ color: colors.muted, fontWeight: '400' }}> · {m.role === 'owner' ? 'propietario' : 'miembro'}</Text>
            </Text>
          </Pressable>
        ))}
      </Card>
      {isAdminUsername(user?.username) ? (
        <>
          <SectionTitle>Crear otro espacio</SectionTitle>
          <Card>
            <Field label="Nombre" value={name} onChangeText={setName} />
            <Button title="Crear" disabled={!name.trim()} onPress={() => act(() => backend.createWorkspace(name.trim()))} />
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}
