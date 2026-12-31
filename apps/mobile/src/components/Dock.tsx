import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './icons';

const ITEM = 54;
const INSET = 6;

const ICONS: Record<string, IconName> = {
  Beranda: 'dashboard',
  Organisasi: 'organization',
  Penjualan: 'sales',
  Stok: 'stock',
  Info: 'info',
};

/** Dock melayang seperti web di ponsel: pil hitam di tengah, thumb putih bergeser ke tab aktif. */
export function Dock({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const x = useRef(new Animated.Value(state.index * ITEM)).current;

  useEffect(() => {
    Animated.spring(x, {
      toValue: state.index * ITEM,
      useNativeDriver: true,
      friction: 7,
      tension: 80,
    }).start();
  }, [state.index, x]);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: 10 + insets.bottom }]}>
      <View style={styles.pill} accessibilityRole="tablist">
        <Animated.View style={[styles.thumb, { transform: [{ translateX: x }] }]} />
        {state.routes.map((route, index) => {
          const active = state.index === index;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={route.name}
              accessibilityState={{ selected: active }}
              style={styles.item}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!active && !event.defaultPrevented) navigation.navigate(route.name);
              }}
            >
              <Icon name={ICONS[route.name] ?? 'info'} color={active ? '#0A0A0A' : '#D4D4D4'} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    padding: INSET,
    borderRadius: 28,
    backgroundColor: '#0A0A0A',
    elevation: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
  },
  thumb: {
    position: 'absolute',
    top: INSET,
    left: INSET,
    width: ITEM,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
  },
  item: { width: ITEM, height: 44, alignItems: 'center', justifyContent: 'center' },
});
