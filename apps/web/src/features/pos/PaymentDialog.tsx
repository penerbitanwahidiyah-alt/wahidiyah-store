import { formatIDR } from '@wahidiyah/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Dialog, Input, MoneyInput } from '../../components/ui';
import { changeFor, quickAmounts } from './logic';

/** Pembayaran tunai saja (D-004). Alasan wajib bila ada produk melebihi stok (D-005, hanya untuk yang berizin). */
export function PaymentDialog({
  total,
  needsReason,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  total: number;
  needsReason: boolean;
  busy: boolean;
  error?: string;
  onClose: () => void;
  /** Uang diterima dalam sen (MinorUnits). */
  onConfirm: (receivedMinor: number, reason: string | null) => void;
}) {
  const [received, setReceived] = useState(0);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const change = changeFor(total, received);
  const enough = received >= total;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !enough) return;
    if (needsReason && reason.trim().length < 3)
      return setReasonError('Alasan wajib diisi (minimal 3 karakter).');
    setReasonError(undefined);
    onConfirm(received, needsReason ? reason.trim() : null);
  }

  return (
    <Dialog open title="Pembayaran Tunai" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="tabular text-pos-total" data-testid="pay-total">
          {formatIDR(total)}
        </p>
        <MoneyInput label="Uang diterima" value={received} onChange={setReceived} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Nominal cepat">
          {quickAmounts(total).map((a, i) => (
            <Button key={a} variant="secondary" size="lg" onClick={() => setReceived(a)}>
              {i === 0 ? 'Uang pas' : formatIDR(a)}
            </Button>
          ))}
        </div>
        <p className="tabular text-body-lg" aria-live="polite" data-testid="pay-change">
          Kembalian: <strong>{enough ? formatIDR(change) : '—'}</strong>
        </p>
        {needsReason ? (
          <div className="rounded-md bg-warning-soft p-3">
            <p className="mb-2 text-caption text-warning">
              Ada produk melebihi stok tercatat. Transaksi akan diberi tanda dan diaudit.
            </p>
            <Input
              label="Alasan penjualan melebihi stok *"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={reasonError}
            />
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        ) : null}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button type="submit" size="lg" loading={busy} disabled={!enough}>
            Selesaikan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
