import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Input } from '../../components/ui';
import { loadAppSettings, setAppSetting } from '../../services/admin';
import { showToast } from '../../lib/toast';

const KEY = 'low_stock_threshold_default';

/** Ambang stok menipis global (QD-1). Ambang per produk (M4/M5) menimpa nilai ini. */
export function GeneralSettings() {
  const [value, setValue] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadAppSettings().then((res) => {
      if (res.ok) {
        const current = res.settings[KEY];
        if (typeof current === 'number') setValue(String(current));
      } else {
        setError(res.message);
      }
      setLoaded(true);
    });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d+$/.test(value) || Number(value) > 1_000_000) {
      return setError('Masukkan bilangan bulat 0 sampai 1.000.000.');
    }
    setError(undefined);
    setBusy(true);
    const res = await setAppSetting(KEY, Number(value));
    setBusy(false);
    if (res.ok) showToast('success', 'Pengaturan disimpan.');
    else setError(res.message);
  }

  return (
    <Card className="max-w-md">
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <h2 className="text-h3">Stok</h2>
        <Input
          label="Ambang stok menipis (bawaan)"
          inputMode="numeric"
          disabled={!loaded}
          hint="Produk dengan stok sama atau di bawah angka ini ditandai Menipis, kecuali produk punya ambang sendiri."
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={error}
        />
        <div>
          <Button type="submit" loading={busy} disabled={!loaded}>
            Simpan
          </Button>
        </div>
      </form>
    </Card>
  );
}
