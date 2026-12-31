import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatIDR } from '../lib/format';
import { colors, font } from '../theme';

const HEIGHT = 160;
const PAD = 6;

/** Grafik garis seperti "Tren penjualan" di web; tiap segmen adalah View yang diputar. */
export function LineChart({ points }: { points: Array<{ t: string; total: number }> }) {
  const [width, setWidth] = useState(0);
  const max = Math.max(1, ...points.map((p) => p.total));
  const dots = points.map((p, i) => ({
    key: p.t,
    x:
      points.length === 1
        ? width / 2
        : PAD + (i * Math.max(0, width - PAD * 2)) / (points.length - 1),
    y: HEIGHT - PAD - (Math.max(0, p.total) / max) * (HEIGHT - PAD * 2),
  }));
  const summary = points.map((p) => `${p.t}: ${formatIDR(p.total)}`).join(', ');

  return (
    <View>
      <View
        style={{ height: HEIGHT }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Grafik penjualan. ${summary}`}
      >
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.grid, { top: PAD + (i * (HEIGHT - PAD * 2)) / 3 }]} />
        ))}
        {width > 0 &&
          dots.slice(1).map((b, i) => {
            const a = dots[i]!;
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            return (
              <View
                key={b.key}
                style={[
                  styles.segment,
                  {
                    width: length,
                    left: (a.x + b.x) / 2 - length / 2,
                    top: (a.y + b.y) / 2 - 1.5,
                    transform: [{ rotate: `${Math.atan2(b.y - a.y, b.x - a.x)}rad` }],
                  },
                ]}
              />
            );
          })}
        {width > 0 &&
          dots.map((d) => (
            <View key={d.key} style={[styles.dot, { left: d.x - 3, top: d.y - 3 }]} />
          ))}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{points[0]?.t}</Text>
        {points.length > 1 ? (
          <Text style={styles.axisText}>{points[points.length - 1]?.t}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.surface2 },
  segment: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: colors.primary },
  dot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  axisText: { color: colors.muted, fontSize: font.caption },
});
