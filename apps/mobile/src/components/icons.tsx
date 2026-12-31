import React from 'react';
import { Text, View } from 'react-native';

/** Ikon garis sederhana bergaya Lucide (sama dengan dock web), digambar dengan View tanpa dependensi. */
export type IconName = 'dashboard' | 'organization' | 'sales' | 'stock' | 'info';

export function Icon({ name, color }: { name: IconName; color: string }) {
  const box = (
    left: number,
    top: number,
    width: number,
    height: number,
    r = 1.5,
  ): React.ReactElement => (
    <View
      key={`${left}-${top}`}
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        borderWidth: 1.6,
        borderColor: color,
        borderRadius: r,
      }}
    />
  );
  const fill = (left: number, top: number, width: number, height: number) => (
    <View
      key={`f${left}-${top}`}
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        backgroundColor: color,
        borderRadius: 1,
      }}
    />
  );

  return (
    <View style={{ width: 20, height: 20 }} importantForAccessibility="no-hide-descendants">
      {name === 'dashboard' && [
        box(2, 2, 7, 9),
        box(11, 2, 7, 6),
        box(2, 13, 7, 5),
        box(11, 10, 7, 8),
      ]}
      {name === 'organization' && [
        box(4, 2, 12, 16),
        fill(7, 5, 2, 2),
        fill(11, 5, 2, 2),
        fill(7, 9, 2, 2),
        fill(11, 9, 2, 2),
        fill(9, 13, 2, 4),
      ]}
      {name === 'sales' && [
        fill(2, 2, 1.6, 16),
        fill(2, 16.4, 16, 1.6),
        fill(6, 10, 2.4, 5),
        fill(10.5, 4, 2.4, 11),
        fill(15, 7, 2.4, 8),
      ]}
      {name === 'stock' && [box(2, 4, 16, 14, 2.5), fill(3, 8.5, 14, 1.6), fill(9.2, 5, 1.6, 4)]}
      {name === 'info' && (
        <View
          style={{
            width: 18,
            height: 18,
            margin: 1,
            borderWidth: 1.6,
            borderColor: color,
            borderRadius: 9,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color, fontSize: 11, lineHeight: 13, fontWeight: '700' }}>i</Text>
        </View>
      )}
    </View>
  );
}
