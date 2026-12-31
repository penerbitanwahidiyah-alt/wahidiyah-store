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
import { colors, radius, space } from '../theme';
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

export function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.metric} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map((o) => (
        <Pressable
          key={o.id}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === o.id }}
          onPress={() => onChange(o.id)}
          style={[styles.segment, value === o.id && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, value === o.id && styles.segmentTextActive]}>
            {o.label}
          </Text>
        </Pressable>
      ))}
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
  contentContainerStyle={{
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: 120,
    gap: space.md,
  }}
  refreshControl={
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
  }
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: space.sm,
  },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  metric: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: 1,
    borderColor: colors.border,
    flex: 1,
    minWidth: 140,
  },
  metricLabel: { fontSize: 12, color: colors.muted },
  metricValue: { fontSize: 24, fontWeight: '600', color: colors.text, marginTop: 2 },
  metricNote: { fontSize: 12, color: colors.muted, marginTop: 2 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    padding: 4,
  },
  segment: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: radius.sm },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.muted, fontSize: 14 },
  segmentTextActive: { color: colors.text, fontWeight: '600' },
  skeleton: { height: 90, borderRadius: radius.lg, backgroundColor: colors.surface2 },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  errorText: { color: colors.danger },
  banner: { backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: space.md },
  bannerText: { color: colors.warning, fontSize: 13 },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    minHeight: 44,
  },
  buttonText: { color: colors.primaryFg, fontWeight: '600' },
  updated: { textAlign: 'center', color: colors.muted, fontSize: 12 },
  empty: { color: colors.muted },
});
