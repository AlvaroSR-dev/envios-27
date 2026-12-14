import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '@/data/AppProvider';
import { ToastProvider } from '@/ui/toast';
import { colors } from '@/ui/theme';

function RootStack() {
  const { authReady, user, memberships, workspaceId } = useApp();

  if (!authReady || (user && memberships === null)) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  const signedIn = !!user;
  const hasWorkspace = signedIn && !!workspaceId;

  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.text },
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !hasWorkspace}>
        <Stack.Screen name="onboarding" options={{ title: 'Bienvenida' }} />
      </Stack.Protected>
      <Stack.Protected guard={hasWorkspace}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="shipment/[id]" options={{ title: 'Envío' }} />
        <Stack.Screen name="code/[id]" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="new-shipment" options={{ title: 'Nueva etiqueta', presentation: 'modal' }} />
        <Stack.Screen name="product/[id]" options={{ title: 'Producto', presentation: 'modal' }} />
        <Stack.Screen name="workspace" options={{ title: 'Espacios', presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ToastProvider>
          <StatusBar style="dark" />
          <RootStack />
        </ToastProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
