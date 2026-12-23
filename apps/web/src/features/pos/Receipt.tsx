import { formatIDR } from '@wahidiyah/shared';
import { Printer, Share2 } from 'lucide-react';
import { Button } from '../../components/ui';
import { receiptText, STORE_INFO } from './logic';
import type { ReceiptData } from './logic';
import { showToast } from '../../lib/toast';

/** Struk digital (D-008): tampil di layar, dicetak lewat browser, atau disalin/dibagikan sebagai teks. */
export function Receipt({ data }: { data: ReceiptData }) {
  async function share() {
    const text = receiptText(data);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Struk ${data.receiptNo}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      showToast('success', 'Teks struk disalin.');
    } catch {
      showToast('error', 'Tidak dapat membagikan struk.');
    }
  }

  return (
    <div>
      <div className="print-area mx-auto w-full max-w-xs bg-white p-4 font-mono text-caption text-black">
        {/* IDENTITAS TOKO */}
        <div className="mb-3 text-center">
          <p className="text-body font-bold tracking-wide">{STORE_INFO.name}</p>
          {STORE_INFO.address ? <p className="mt-1">{STORE_INFO.address}</p> : null}
          {STORE_INFO.phone ? <p>Telp: {STORE_INFO.phone}</p> : null}
        </div>

        <hr className="my-2 border-dashed border-black" />

        {/* INFORMASI TRANSAKSI */}
        <div className="my-2 space-y-1">
          <div className="flex justify-between gap-2">
            <span>No. Struk</span>
            <span className="font-bold">{data.receiptNo}</span>
          </div>
          {data.voided ? (
            <p className="py-2 text-center font-bold tracking-wider">*** DIBATALKAN ***</p>
          ) : null}
          <div className="flex justify-between gap-2">
            <span>Tanggal</span>
            <span>{data.createdAt}</span>
          </div>
          {data.cashier ? (
            <div className="flex justify-between gap-2">
              <span>Kasir</span>
              <span>{data.cashier}</span>
            </div>
          ) : null}
        </div>

        <hr className="my-2 border-dashed border-black" />

        {/* DAFTAR BARANG */}
        <div className="my-3 space-y-3">
          {data.items.map((i, idx) => (
            <div key={`${i.source ?? ''}-${i.name}-${idx}`}>
              <p className="font-bold">{i.name}</p>
              {i.source ? <p className="text-[10px]">ID: {i.source}</p> : null}
              <div className="mt-1 flex justify-between gap-2">
                <span>
                  {i.qty} x {formatIDR(i.unitPrice)}
                </span>
                <span className="font-bold">{formatIDR(i.subtotal)}</span>
              </div>
              {i.components?.length ? (
                <ul className="mt-1 pl-3">
                  {i.components.map((c) => (
                    <li key={c.name}>
                      {c.name} x {c.qty}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>

        <hr className="my-2 border-dashed border-black" />

        {/* PEMBAYARAN */}
        <div className="my-3 space-y-2">
          <div className="flex items-center justify-between font-bold">
            <span>TOTAL</span>
            <span className="text-body">{formatIDR(data.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>Tunai</span>
            <span>{formatIDR(data.received)}</span>
          </div>
          <div className="flex justify-between">
            <span>Kembali</span>
            <span>{formatIDR(data.change)}</span>
          </div>
        </div>

        <hr className="my-2 border-dashed border-black" />

        {/* PENUTUP */}
        <div className="mt-3 text-center">
          <p className="font-bold">{STORE_INFO.footer}</p>
        </div>
      </div>
      <div className="mt-3 flex justify-center gap-2">
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          Cetak
        </Button>
        <Button variant="secondary" onClick={() => void share()}>
          <Share2 className="h-4 w-4" aria-hidden="true" />
          Bagikan
        </Button>
      </div>
    </div>
  );
}
