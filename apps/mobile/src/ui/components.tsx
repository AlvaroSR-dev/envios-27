import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { colors, radius, space } from './theme';
import { useFileUrl } from '../data/hooks';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  variant = 'primary',
  loading,
  large,
  style,
  disabled,
  ...rest
}: PressableProps & { title: string; variant?: Variant; loading?: boolean; large?: boolean; style?: StyleProp<ViewStyle> }) {
  const v = buttonVariants[variant];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        large && styles.buttonLarge,
        { backgroundColor: v.bg, borderColor: v.border },
        (pressed || disabled) && { opacity: disabled ? 0.45 : 0.85 },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <Text style={[styles.buttonText, large && styles.buttonTextLarge, { color: v.fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const buttonVariants: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: colors.primaryText, border: colors.primary },
  secondary: { bg: colors.card, fg: colors.primary, border: colors.primary },
  ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
  danger: { bg: colors.card, fg: colors.danger, border: colors.danger },
};

export function Field({ label, error, ...rest }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ marginBottom: space(3) }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={[styles.input, rest.multiline && { minHeight: 80, textAlignVertical: 'top' }, error && { borderColor: colors.danger }]}
        {...rest}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Chip({
  label,
  selected,
  onPress,
  tone,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const t = tone ?? 'neutral';
  const bg = selected ? colors.primary : t === 'success' ? colors.successSoft : t === 'warning' ? colors.warningSoft : t === 'danger' ? colors.dangerSoft : colors.card;
  const fg = selected ? colors.primaryText : t === 'success' ? colors.success : t === 'warning' ? colors.warning : t === 'danger' ? colors.danger : colors.text;
  const content = <Text style={[styles.chipText, { color: fg }]}>{label}</Text>;
  if (!onPress) return <View style={[styles.chip, { backgroundColor: bg, borderColor: bg === colors.card ? colors.border : bg }]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, styles.chipTouchable, { backgroundColor: bg, borderColor: selected ? colors.primary : colors.border }]}
    >
      {content}
    </Pressable>
  );
}

/** Selector simple de una opción mediante chips. */
export function ChipSelect<T extends string>({
  label,
  options,
  value,
  onChange,
  allowNone,
}: {
  label?: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T | null) => void;
  allowNone?: string;
}) {
  return (
    <View style={{ marginBottom: space(3) }}>
      {label ? <Label>{label}</Label> : null}
      <View style={styles.chipRow}>
        {allowNone ? <Chip label={allowNone} selected={value === null} onPress={() => onChange(null)} /> : null}
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.section}>{children}</Text>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Text style={styles.muted}>{hint}</Text> : null}
    </View>
  );
}

export function Banner({ text, tone = 'warning' }: { text: string; tone?: 'warning' | 'danger' | 'success' }) {
  const bg = tone === 'danger' ? colors.dangerSoft : tone === 'success' ? colors.successSoft : colors.warningSoft;
  const fg = tone === 'danger' ? colors.danger : tone === 'success' ? colors.success : colors.warning;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

/** Miniatura a partir de una clave privada (URL firmada) o una URI local. */
export function Thumb({ objectKey, uri, size = 56 }: { objectKey?: string | null; uri?: string | null; size?: number }) {
  const url = useFileUrl(uri ? null : objectKey);
  const src = uri ?? url.data;
  return (
    <View style={[styles.thumb, { width: size, height: size }]}>
      {src ? (
        <Image source={{ uri: src }} style={{ width: size, height: size, borderRadius: radius.sm }} resizeMode="cover" />
      ) : (
        <Text style={{ fontSize: size / 2.6, color: colors.muted }}>📦</Text>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: space(4),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  buttonLarge: { minHeight: 56 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  buttonTextLarge: { fontSize: 17, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: space(1.5) },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space(3),
    paddingVertical: space(3),
    fontSize: 16,
    color: colors.text,
  },
  error: { color: colors.danger, marginTop: space(1), fontSize: 13 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  chip: { paddingHorizontal: space(2.5), paddingVertical: space(1), borderRadius: 999, borderWidth: 1 },
  chipTouchable: { paddingVertical: space(2), paddingHorizontal: space(3.5) },
  chipText: { fontSize: 13, fontWeight: '600' },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space(4),
    borderWidth: 1,
    borderColor: colors.border,
  },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: space(5), marginBottom: space(2) },
  empty: { alignItems: 'center', padding: space(10), gap: space(2) },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, textAlign: 'center' },
  banner: { padding: space(3), borderRadius: radius.md, marginBottom: space(3) },
  thumb: { backgroundColor: colors.bg, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
