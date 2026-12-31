import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, font, radius, space } from '../theme';

/** Pilihan tarik-turun seperti <select> pada web. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value)?.label ?? '';
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        style={styles.field}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        onPress={() => setOpen(true)}
      >
        <Text style={styles.value}>{current}</Text>
        <Text style={styles.value}>⌄</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={styles.backdrop}
          accessibilityLabel="Tutup pilihan"
          onPress={() => setOpen(false)}
        >
          <View style={styles.sheet}>
            {options.map((o) => (
              <Pressable
                key={o.id}
                style={[styles.option, o.id === value && styles.optionActive]}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: o.id === value }}
                onPress={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                <Text style={styles.value}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  label: { width: 72, color: colors.muted, fontSize: font.caption },
  field: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  value: { color: colors.text, fontSize: 14 },
  backdrop: { flex: 1, justifyContent: 'center', padding: space.xl, backgroundColor: '#00000099' },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.sm },
  option: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
  },
  optionActive: { backgroundColor: colors.surface2 },
});
