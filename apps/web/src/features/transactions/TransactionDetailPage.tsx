import { can, formatIDR, isSuperAdmin } from '@wahidiyah/shared';
import { Clock, Receipt as ReceiptIcon, TriangleAlert, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import {
  Badge,
  Button,
  Card,
  Dialog,
  HoldButton,
  Input,
  Skeleton,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { getLocalTransactionById } from '../../offline/posStore';
import type { LocalSaleWithItems } from '../../offline/posStore';
import { getTransaction, voidSale } from '../../services/pos';
import type { SaleBundle, TransactionItemRow, TransactionRow } from '../../services/pos';
import { localBundles } from '../../offline/saleLines';
import { receiptItems } from '../pos/logic';
import { Receipt } from '../pos/Receipt';
import { showToast } from '../../lib/toast';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'local'; data: LocalSaleWithItems }
  | { phase: 'ready'; tx: TransactionRow; items: TransactionItemRow[]; bundles: SaleBundle[] };

/** W-10. Detail transaksi, struk digital, dan pembatalan (hanya pos.void), plus tampilan transaksi lokal. */
export function TransactionDetailPage() {
  const { id } = useParams();
  const { context, selectedOrgId: orgId } = useAuth();
  const combined = orgId === null && Boolean(context && isSuperAdmin(context));
  // Organisasi yang transaksinya boleh ditampilkan pada mode saat ini.
  const scopeKey = combined
    ? (context?.memberships.map((m) => m.organization_id).join(',') ?? '')
    : (orgId ?? '');
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [showReceipt, setShowReceipt] = useState(false);
  const [voiding, setVoiding] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const inScope = (organizationId: string) => scopeKey.split(',').includes(organizationId);
    // Periksa apakah id merujuk pada transaksi lokal yang belum/sedang disinkronkan.
    const local = await getLocalTransactionById(id).catch(() => null);
    if (local && inScope(local.transaction.organization_id)) {
      if (local.transaction.sync_status !== 'synced' || !local.transaction.server_transaction_id) {
        setState({ phase: 'local', data: local });
        return;
      }
      // Bila sudah tersinkron dan offline, tetap tampilkan data lokal bila server gagal.
      const res = await getTransaction(local.transaction.server_transaction_id);
      if (res.ok && res.transaction) {
        setState({
          phase: 'ready',
          tx: res.transaction,
          items: res.items,
          bundles: res.bundles ?? [],
        });
        return;
      }
      setState({ phase: 'local', data: local });
      return;
    }

    const res = await getTransaction(id);
    if (!res.ok) return setState({ phase: 'error', message: res.message });
    if (!res.transaction || !inScope(res.transaction.organization_id))
      return setState({ phase: 'error', message: 'Transaksi tidak ditemukan.' });
    setState({
      phase: 'ready',
      tx: res.transaction,
      items: res.items,
      bundles: res.bundles ?? [],
    });
  }, [id, scopeKey]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.phase === 'loading') return <Skeleton className="h-64 max-w-3xl" />;
  if (state.phase === 'error') {
    return (
      <div
        role="alert"
        className="max-w-3xl rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
      >
        {state.message}{' '}
        <Link className="underline" to="/transaksi">
          Kembali ke daftar
        </Link>
      </div>
    );
  }

  if (state.phase === 'local') {
    const { transaction: ltx, items: litems } = state.data;
    const isPending = ltx.sync_status !== 'synced';
    return (
      <div className="max-w-3xl">
        <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
          <Link className="underline" to="/transaksi">
            Transaksi
          </Link>{' '}
          / {ltx.server_receipt_no ?? ltx.local_receipt_no}
        </nav>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="text-h1">{ltx.server_receipt_no ?? ltx.local_receipt_no}</h1>
          {isPending ? (
            <Badge tone="warning" icon={Clock}>
              Menunggu sinkronisasi
            </Badge>
          ) : (
            <Badge tone="success">Tersinkron</Badge>
          )}
          {ltx.has_oversell ? (
            <Badge tone="warning" icon={TriangleAlert}>
              Melebihi stok
            </Badge>
          ) : null}
        </div>
        <Card className="mb-4">
          <p className="text-body">
            Dibuat lokal: {formatDateTimeWIB(ltx.client_created_at)} · Kasir:{' '}
            {ltx.cashier_name ?? '—'} · {ltx.org_code}
          </p>
          <p className="mt-1 text-caption text-ink-muted">
            ID Idempotensi: <code>{ltx.idempotency_key}</code>
          </p>
          {ltx.last_error ? (
            <p className="mt-2 text-caption text-danger">Catatan sinkron: {ltx.last_error}</p>
          ) : null}
        </Card>
        <Table>
          <thead>
            <tr>
              <Th>Produk</Th>
              <Th className="text-right">Harga snapshot</Th>
              <Th className="text-right">Jumlah</Th>
              <Th className="text-right">Subtotal</Th>
            </tr>
          </thead>
          <tbody>
            {litems.map((i) => (
              <tr key={i.id}>
                <Td className="font-medium">
                  {i.product_name}
                  <BundleContents
                    components={i.components?.map((c) => ({
                      name: c.product_name,
                      qty: c.quantity_per_bundle * i.quantity,
                    }))}
                  />
                </Td>
                <Td className="tabular text-right">{formatIDR(i.unit_price_minor)}</Td>
                <Td className="tabular text-right">{i.quantity}</Td>
                <Td className="tabular text-right">{formatIDR(i.subtotal_minor)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <dl className="tabular mt-4 grid max-w-xs grid-cols-2 gap-1 text-body">
          <dt>Total</dt>
          <dd className="text-right font-bold">{formatIDR(ltx.total_minor)}</dd>
          <dt>Uang diterima</dt>
          <dd className="text-right">{formatIDR(ltx.received_minor)}</dd>
          <dt>Kembalian</dt>
          <dd className="text-right">{formatIDR(ltx.change_minor)}</dd>
        </dl>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setShowReceipt(true)}>
            <ReceiptIcon className="h-4 w-4" aria-hidden="true" />
            Lihat struk
          </Button>
        </div>
        {showReceipt ? (
          <Dialog open title="Struk" onClose={() => setShowReceipt(false)}>
            <Receipt
              data={{
                receiptNo: ltx.server_receipt_no ?? ltx.local_receipt_no,
                createdAt: formatDateTimeWIB(ltx.client_created_at),
                cashier: ltx.cashier_name,
                items: receiptItems(
                  litems
                    .filter((i) => i.kind !== 'bundle')
                    .map((i) => ({
                      product_name: i.product_name,
                      quantity: i.quantity,
                      unit_price: i.unit_price_decimal,
                      subtotal: (i.subtotal_minor / 100).toFixed(2),
                    })),
                  localBundles(litems),
                ),
                total: ltx.total_minor,
                received: ltx.received_minor,
                change: ltx.change_minor,
                pendingSync: isPending,
              }}
            />
            <div className="mt-3 flex justify-end">
              <Button variant="secondary" onClick={() => setShowReceipt(false)}>
                Tutup
              </Button>
            </div>
          </Dialog>
        ) : null}
      </div>
    );
  }

  const { tx, items, bundles } = state;
  const voided = tx.status === 'voided';
  // Izin dan label selalu mengikuti organisasi asal transaksi.
  const org = context?.memberships.find((m) => m.organization_id === tx.organization_id);
  const canVoid = Boolean(context && can(context, tx.organization_id, 'pos.void'));

  return (
    <div className="max-w-3xl">
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/transaksi">
          Transaksi
        </Link>{' '}
        / {tx.receipt_no}
      </nav>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-h1">{tx.receipt_no}</h1>
        {voided ? (
          <Badge tone="neutral" icon={Undo2}>
            Dibatalkan
          </Badge>
        ) : (
          <Badge tone="success">Selesai</Badge>
        )}
        {tx.has_oversell ? (
          <Badge tone="warning" icon={TriangleAlert}>
            Melebihi stok
          </Badge>
        ) : null}
      </div>

      <Card className="mb-4">
        <p className="text-body">
          {formatDateTimeWIB(tx.created_at)} · Penginput: {tx.created_by_name ?? '—'} ·{' '}
          {combined && org ? `${org.code} (${org.name})` : org?.code}
        </p>
        {tx.has_oversell ? (
          <p className="mt-2 text-caption text-warning">
            Alasan melebihi stok: {tx.oversell_reason}
          </p>
        ) : null}
        {voided ? (
          <p className="mt-2 text-caption text-ink-muted">
            Dibatalkan {tx.voided_at ? formatDateTimeWIB(tx.voided_at) : ''} oleh{' '}
            {tx.voided_by_name ?? '—'}. Alasan: {tx.void_reason}. Stok dikembalikan dan kas dibalik;
            catatan asli tetap tersimpan.
          </p>
        ) : null}
      </Card>

      <Table>
        <thead>
          <tr>
            <Th>Produk</Th>
            <Th className="text-right">Harga saat transaksi</Th>
            <Th className="text-right">Jumlah</Th>
            <Th className="text-right">Subtotal</Th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.product_id}>
              <Td className="font-medium">{i.product_name}</Td>
              <Td className="tabular text-right">{formatIDR(priceToMinor(i.unit_price))}</Td>
              <Td className="tabular text-right">{i.quantity}</Td>
              <Td className="tabular text-right">{formatIDR(priceToMinor(i.subtotal))}</Td>
            </tr>
          ))}
          {bundles.map((b) => (
            <tr key={b.bundle_id}>
              <Td className="font-medium">
                {b.bundle_name}
                <BundleContents
                  components={b.components.map((c) => ({
                    name: c.product_name,
                    qty: c.total_quantity,
                  }))}
                />
              </Td>
              <Td className="tabular text-right">{formatIDR(priceToMinor(b.unit_price))}</Td>
              <Td className="tabular text-right">{b.quantity}</Td>
              <Td className="tabular text-right">{formatIDR(priceToMinor(b.subtotal))}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <dl className="tabular mt-4 grid max-w-xs grid-cols-2 gap-1 text-body">
        <dt>Total</dt>
        <dd className="text-right font-bold">{formatIDR(priceToMinor(tx.total_amount))}</dd>
        <dt>Uang diterima</dt>
        <dd className="text-right">{formatIDR(priceToMinor(tx.amount_received))}</dd>
        <dt>Kembalian</dt>
        <dd className="text-right">{formatIDR(priceToMinor(tx.change_amount))}</dd>
      </dl>

      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setShowReceipt(true)}>
          <ReceiptIcon className="h-4 w-4" aria-hidden="true" />
          Lihat struk
        </Button>
        {canVoid && !voided ? (
          <Button variant="destructive" onClick={() => setVoiding(true)}>
            Batalkan transaksi
          </Button>
        ) : null}
      </div>

      {showReceipt ? (
        <Dialog open title="Struk" onClose={() => setShowReceipt(false)}>
          <Receipt
            data={{
              receiptNo: tx.receipt_no,
              createdAt: formatDateTimeWIB(tx.created_at),
              cashier: tx.created_by_name,
              items: receiptItems(items, bundles),
              total: priceToMinor(tx.total_amount),
              received: priceToMinor(tx.amount_received),
              change: priceToMinor(tx.change_amount),
              voided,
            }}
          />
          <div className="mt-3 flex justify-end">
            <Button variant="secondary" onClick={() => setShowReceipt(false)}>
              Tutup
            </Button>
          </div>
        </Dialog>
      ) : null}
      {voiding ? (
        <VoidDialog
          id={tx.id}
          onClose={() => setVoiding(false)}
          onDone={() => {
            setVoiding(false);
            showToast('success', 'Transaksi dibatalkan. Stok dikembalikan dan kas dibalik.');
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function BundleContents({ components }: { components?: Array<{ name: string; qty: number }> }) {
  if (!components?.length) return null;
  return (
    <ul aria-label="Isi paket" className="text-caption font-normal text-ink-muted">
      {components.map((c) => (
        <li key={c.name}>
          {c.name} x {c.qty}
        </li>
      ))}
    </ul>
  );
}

function VoidDialog({
  id,
  onClose,
  onDone,
}: {
  id: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const trimmed = reason.trim();
  const reasonValid = trimmed.length >= 3 && trimmed.length <= 500;

  // Pembatalan hanya lewat tahan-tombol; Enter pada kolom alasan tidak boleh mengirim.
  function blockSubmit(e: FormEvent) {
    e.preventDefault();
  }

  async function confirmVoid() {
    if (busy) return;
    if (!reasonValid) return setError('Alasan wajib diisi (3 sampai 500 karakter).');
    setBusy(true);
    const res = await voidSale(id, trimmed);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title="Batalkan transaksi" onClose={onClose}>
      <form onSubmit={blockSubmit} noValidate className="flex flex-col gap-3">
        <p className="text-body">Dampak pembatalan:</p>
        <ul className="list-disc pl-5 text-caption text-ink-muted">
          <li>Stok produk dikembalikan lewat catatan pergerakan stok.</li>
          <li>Kas dibalik lewat catatan pembalik; riwayat asli tetap ada.</li>
          <li>Ditolak bila hasil penjualan sudah terpakai sehingga saldo akan negatif.</li>
        </ul>
        <Input
          label="Alasan *"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError(undefined);
          }}
          error={error}
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <HoldButton
            size="md"
            radius={9999}
            backgroundColor="var(--surface)"
            textColor="var(--danger)"
            fillColor="var(--danger)"
            fillTextColor="#ffffff"
            doneLabel="Memproses…"
            holdTime={1500}
            disabled={busy || !reasonValid}
            onHold={() => void confirmVoid()}
          >
            Tahan untuk batalkan transaksi
          </HoldButton>
        </div>
      </form>
    </Dialog>
  );
}
