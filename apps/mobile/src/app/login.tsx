import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/data/AppProvider';
import { ADMIN_USERNAME, MIN_PASSWORD_LENGTH, usernameError } from '@/domain/rules';
import { Banner, Button, Field } from '@/ui/components';
import { colors, space } from '@/ui/theme';

export default function LoginScreen() {
  const { backend } = useApp();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    const invalid = usernameError(username);
    if (invalid) return setError(invalid);
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
    if (mode === 'signup' && password !== repeat) return setError('Las contraseñas no coinciden');
    setBusy(true);
    try {
      if (mode === 'signin') await backend.signIn(username, password);
      else await backend.signUp(username, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo continuar');
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setMode(mode === 'signin' ? 'signup' : 'signin');
    setRepeat('');
    setError(null);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: space(6), gap: space(2), maxWidth: 480, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 40, marginTop: space(10) }}>📦</Text>
          <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text }}>Envíos 27</Text>
          <Text style={{ fontSize: 15, color: colors.muted, marginBottom: space(6) }}>
            {mode === 'signin'
              ? 'Entra con tu nombre de usuario y tu contraseña.'
              : 'Elige un nombre de usuario y una contraseña. No hace falta correo ni ningún otro dato.'}
          </Text>

          {backend.kind === 'demo' ? (
            <Banner text="Modo demostración: los datos se guardan solo en este dispositivo. Configura Supabase para sincronizar entre móviles." />
          ) : null}
          {error ? <Banner tone="danger" text={error} /> : null}

          <Field
            label="Usuario"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            placeholder="Ej. ana"
          />
          <Field
            label="Contraseña"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            onSubmitEditing={mode === 'signin' ? submit : undefined}
          />
          {mode === 'signup' ? (
            <>
              <Field label="Repite la contraseña" value={repeat} onChangeText={setRepeat} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
              <Text style={{ color: colors.muted, fontSize: 13 }}>
                Mínimo {MIN_PASSWORD_LENGTH} caracteres. El usuario «{ADMIN_USERNAME}» está reservado para el administrador, que es quien
                te dará acceso.
              </Text>
            </>
          ) : null}
          <Button large title={mode === 'signin' ? 'Entrar' : 'Crear usuario'} onPress={submit} loading={busy} />
          <View style={{ height: space(2) }} />
          <Button variant="ghost" title={mode === 'signin' ? 'Primera vez: crear usuario' : 'Ya tengo usuario'} onPress={switchMode} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
