import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Dialog, Input } from '../../components/ui';
import { adjustStock } from '../../services/inventory';
import type { StockRow } from '../../services/inventory';
import { ADJUST_LABELS, computeAdjustment } from './logic';
import type { AdjustType } from './logic';

/** Dialog Sesuaikan (W-07): jenis, jumlah, alasan wajib, dan pratinjau stok sebelum dan sesudah. */
export function AdjustDialog({
  product,
  onClose,
  onDone,
}: {
  product: StockRow;
  onClose: () => void;
  onDone: (balanceAfter: number) => void;
}) {
  const [type, setType] = useState<AdjustType>('stock_in');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [serverError, setServerError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const preview = computeAdjustment(type, qty, product.stock_qty);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !preview.ok) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3 || trimmed.length > 500) {
      return setReasonError('Alasan wajib diisi (3 sampai 500 karakter).');
    }
    setReasonError(undefined);
    setServerError(undefined);
    setBusy(true);
    const quantity = type === 'adjustment' ? preview.delta : Math.abs(preview.delta);
    const res = await adjustStock(product.product_id, type, quantity, trimmed);
    setBusy(false);
    if (res.ok) onDone(res.balanceAfter);
    else setServerError(res.message);
  }

  return (
    <Dialog open title={`Sesuaikan stok: ${product.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1">
          <legend className="text-caption">Jenis</legend>
          {(Object.keys(ADJUST_LABELS) as AdjustType[]).map((t) => (
            <label key={t} className="flex items-center gap-2 text-body">
              <input
                type="radio"
                name="adjust-type"
                checked={type === t}
                onChange={() => {
                  setType(t);
                  setQty('');
                }}
              />
              {ADJUST_LABELS[t]}
            </label>
          ))}
        </fieldset>
        <Input
          label={type === 'adjustment' ? 'Selisih (boleh negatif)' : 'Jumlah'}
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          error={!preview.ok && !preview.empty ? preview.error : undefined}
          hint={
            type === 'adjustment'
              ? 'Contoh: -2 bila hitungan fisik kurang 2 dari catatan.'
              : undefined
          }
        />
        <p className="tabular text-body" aria-live="polite">
          Stok sebelum: <strong>{product.stock_qty}</strong> → sesudah:{' '}
          <strong>{preview.ok ? preview.after : '—'}</strong>
        </p>
        <Input
          label="Alasan *"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={reasonError}
          hint="Wajib; tercatat di riwayat pergerakan stok."
        />
        {serverError ? (
          <p role="alert" className="text-caption text-danger">
            {serverError}
          </p>
        ) : null}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy} disabled={!preview.ok}>
            Simpan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
