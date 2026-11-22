import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Dialog, Input } from '../../components/ui';
import { reverseCashTransaction } from '../../services/finance';

/** Pembalikan catatan keuangan (FIN-9): alasan wajib; catatan asli tidak diubah atau dihapus. */
export function ReverseDialog({
  transactionId,
  summary,
  onClose,
  onDone,
}: {
  transactionId: string;
  summary: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3 || trimmed.length > 500)
      return setError('Alasan wajib diisi (3 sampai 500 karakter).');
    setBusy(true);
    const res = await reverseCashTransaction(transactionId, trimmed);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title="Balik catatan" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="text-body">{summary}</p>
        <p className="text-caption text-ink-muted">
          Catatan asli tetap tersimpan. Sistem membuat catatan pembalik sehingga saldo sumber dana
          dipulihkan.
        </p>
        <Input
          label="Alasan *"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={error}
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" variant="destructive" loading={busy}>
            Balik catatan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
