import React from 'react';
import { View } from 'react-native';
import { useOrg } from '../OrgContext';
import { Segmented } from './ui';

/** Pemilih organisasi (BTWP, BUWP, Gabungan) dan rentang waktu tetap (hari ini, 7 hari, semua). */
export function Filters({ withRange = true }: { withRange?: boolean }) {
  const { org, setOrg, range, setRange } = useOrg();
  return (
    <View style={{ gap: 8 }}>
      <Segmented
        value={org ?? 'ALL'}
        options={[
          { id: 'ALL', label: 'Gabungan' },
          { id: 'BTWP', label: 'BTWP' },
          { id: 'BUWP', label: 'BUWP' },
        ]}
        onChange={(v) => setOrg(v === 'ALL' ? null : (v as 'BTWP' | 'BUWP'))}
      />
      {withRange ? (
        <Segmented
          value={range}
          options={[
            { id: 'today', label: 'Hari ini' },
            { id: '7d', label: '7 hari' },
            { id: 'all', label: 'Semua' },
          ]}
          onChange={setRange}
        />
      ) : null}
    </View>
  );
}
