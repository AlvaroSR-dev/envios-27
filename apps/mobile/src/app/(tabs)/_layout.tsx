import React from 'react';
import { Pressable, Text } from 'react-native';
import { Tabs, router } from 'expo-router';
import { useApp } from '@/data/AppProvider';
import { useShipments } from '@/data/hooks';
import { colors } from '@/ui/theme';

const icon = (glyph: string) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.55 }}>{glyph}</Text>;
  };

function WorkspaceButton() {
  const { memberships, workspaceId } = useApp();
  const name = memberships?.find((m) => m.workspace.id === workspaceId)?.workspace.name ?? '';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Cambiar de espacio" onPress={() => router.push('/workspace')} hitSlop={10} style={{ paddingHorizontal: 16 }}>
      <Text style={{ color: colors.primary, fontWeight: '600' }}>{name} ▾</Text>
    </Pressable>
  );
}

export default function TabsLayout() {
  const { data } = useShipments();
  const pending = data.filter((s) => s.status === 'pending' && !s.deletedAt).length;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        headerRight: () => <WorkspaceButton />,
        sceneStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { color: colors.text },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Pendientes', tabBarIcon: icon('📦'), tabBarBadge: pending > 0 ? pending : undefined }}
      />
      <Tabs.Screen name="sent" options={{ title: 'Enviado', tabBarIcon: icon('✅') }} />
      <Tabs.Screen
        name="add"
        options={{ title: 'Añadir', tabBarIcon: icon('➕') }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/new-shipment');
          },
        }}
      />
      <Tabs.Screen name="catalog" options={{ title: 'Catálogo', tabBarIcon: icon('🏷️') }} />
      <Tabs.Screen name="settings" options={{ title: 'Ajustes', tabBarIcon: icon('⚙️') }} />
    </Tabs>
  );
}
