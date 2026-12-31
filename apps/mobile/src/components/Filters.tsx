import React from 'react';
import { View } from 'react-native';
import { useOrg } from '../OrgContext';
import { Select } from './Select';

/** Pemilih organisasi (Gabungan, BTWP, BUWP) dan periode, bergaya web di ponsel. */
export function Filters({ withRange = true }: { withRange?: boolean }) {
  const { org, setOrg, range, setRange } = useOrg();
  return (
    <View style={{ gap: 8 }}>
      <Select
        label="Organisasi"
        value={org ?? 'ALL'}
        options={[
          { id: 'ALL', label: 'Gabungan' },
          { id: 'BTWP', label: 'BTWP' },
          { id: 'BUWP', label: 'BUWP' },
        ]}
        onChange={(v) => setOrg(v === 'ALL' ? null : (v as 'BTWP' | 'BUWP'))}
      />
      {withRange ? (
        <Select
          label="Periode"
          value={range}
          options={[
            { id: 'today', label: 'Hari ini' },
            { id: '7d', label: '7 hari terakhir' },
            { id: 'all', label: 'Semua' },
          ]}
          onChange={setRange}
        />
      ) : null}
    </View>
  );
}
