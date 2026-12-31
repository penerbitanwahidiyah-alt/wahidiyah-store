import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ReactNode } from 'react';
import { colors, font, radius, space } from '../theme';
import type { PublicState } from '../hooks/usePublicData';
import { formatTime } from '../lib/format';

export function Card({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <View style={styles.card}>
      {title ? (
        <Text style={styles.cardTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/** Kartu angka; `dark` = sorotan penjualan selebar layar seperti di web. */
export function Metric({
  label,
  value,
  note,
  dark = false,
}: {
  label: string;
  value: string;
  note?: string;
  dark?: boolean;
}) {
  return (
    <View
      style={[styles.metric, dark && styles.metricDark]}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={[styles.metricLabel, dark && styles.onDarkMuted]}>{label}</Text>
      <Text style={[styles.metricValue, dark && styles.onDark]}>{value}</Text>
      {note ? <Text style={[styles.metricLabel, dark && styles.onDarkMuted]}>{note}</Text> : null}
    </View>
  );
}

/** Banner gelap seperti sambutan dashboard web. */
export function Hero() {
  return (
    <View style={styles.hero}>
      <Text style={styles.eyebrow}>SISTEM KASIR DIGITAL</Text>
      <Text style={styles.heroTitle} accessibilityRole="header">
        Selamat datang.
      </Text>
      <Text style={[styles.heroText, styles.onDarkMuted]}>
        Pantau aktivitas toko, penjualan, dan persediaan dalam satu tampilan.
      </Text>
    </View>
  );
}

/** Kerangka layar: loading skeleton, error + Coba lagi, banner data lama, tarik-untuk-muat-ulang, dan "Diperbarui hh:mm". */
export function Screen<T>({
  state,
  refreshing,
  onRefresh,
  onRetry,
  updatedAt,
  children,
  header,
}: {
  state: PublicState<T>;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  updatedAt?: (data: T) => string | undefined;
  children: (data: T) => ReactNode;
  header?: ReactNode;
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {header}
      {state.phase === 'loading' ? (
        <View accessibilityLabel="Memuat" style={{ gap: space.md }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skeleton} />
          ))}
          <ActivityIndicator />
        </View>
      ) : state.phase === 'error' ? (
        <View style={styles.errorBox} accessibilityRole="alert">
          <Text style={styles.errorText}>{state.message}</Text>
          <Pressable onPress={onRetry} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Coba lagi</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {state.stale ? (
            <View style={styles.banner} accessibilityRole="alert">
              <Text style={styles.bannerText}>
                Tidak terhubung. Menampilkan data terakhir
                {state.savedAt ? ` (${formatTime(state.savedAt)})` : ''}.
              </Text>
            </View>
          ) : null}
          {children(state.data)}
          {updatedAt && updatedAt(state.data) ? (
            <Text style={styles.updated}>Diperbarui {formatTime(updatedAt(state.data)!)}</Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={styles.empty}>{text}</Text>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 110, gap: space.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: space.sm,
  },
  cardTitle: { fontSize: font.h3, fontWeight: '600', color: colors.text },
  metric: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
    flexGrow: 1,
    flexBasis: '45%',
    gap: space.xs,
  },
  metricDark: { backgroundColor: colors.dark, borderColor: colors.dark, flexBasis: '100%' },
  metricLabel: { fontSize: font.caption, color: colors.muted },
  metricValue: { fontSize: font.h2, fontWeight: '600', color: colors.text },
  onDark: { color: '#FFFFFF' },
  onDarkMuted: { color: colors.darkMuted },
  hero: {
    backgroundColor: colors.dark,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: 20,
    gap: space.sm,
  },
  eyebrow: { color: colors.darkMuted, fontSize: font.caption, letterSpacing: 2 },
  heroTitle: { color: '#FFFFFF', fontSize: font.h1, fontWeight: '600' },
  heroText: { fontSize: font.body },
  skeleton: { height: 90, borderRadius: radius.md, backgroundColor: colors.surface2 },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  errorText: { color: colors.danger },
  banner: { backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: space.md },
  bannerText: { color: colors.warning, fontSize: font.body },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  buttonText: { color: colors.primaryFg, fontWeight: '600' },
  updated: { textAlign: 'center', color: colors.muted, fontSize: font.caption },
  empty: { color: colors.muted, fontSize: font.body },
});
