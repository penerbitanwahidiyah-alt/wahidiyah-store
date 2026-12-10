import { formatIDR } from '@wahidiyah/shared';
import { Printer, Share2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui';
import { receiptText, STORE_INFO } from './logic';
import type { ReceiptData } from './logic';

/** Struk digital (D-008): tampil di layar, dicetak lewat browser, atau disalin/dibagikan sebagai teks. */
export function Receipt({ data }: { data: ReceiptData }) {
  const [notice, setNotice] = useState<string>();

  async function share() {
    const text = receiptText(data);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Struk ${data.receiptNo}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNotice('Teks struk disalin.');
    } catch {
      setNotice('Tidak dapat membagikan struk.');
    }
  }

  return (
    <div>
      <div className="print-area mx-auto w-full max-w-xs rounded-md border border-border bg-white p-4 font-mono text-caption text-black">
        <p className="text-center text-body font-bold">{STORE_INFO.name}</p>

        {STORE_INFO.address ? (
          <p className="text-center">{STORE_INFO.address}</p>
        ) : null}

        {STORE_INFO.phone ? (
          <p className="text-center">Telp: {STORE_INFO.phone}</p>
        ) : null}

        <p className="text-center">No. {data.receiptNo}</p>
        <p className="text-center">{data.createdAt}</p>
        {data.cashier ? <p className="text-center">Kasir: {data.cashier}</p> : null}
        {data.voided ? <p className="my-1 text-center font-bold">*** DIBATALKAN ***</p> : null}
        <hr className="my-2 border-dashed" />
        <ul>
          {data.items.map((i) => (
            <li key={i.name} className="mb-1">
              <div>
                {i.name}{i.source ? ` (${i.source})` : ''}
              </div>
              <div className="flex justify-between">
                <span>
                  {i.qty} x {formatIDR(i.unitPrice)}
                </span>
                <span>{formatIDR(i.subtotal)}</span>
              </div>
            </li>
          ))}
        </ul>
        <hr className="my-2 border-dashed" />
        <div className="flex justify-between font-bold">
          <span>Total</span>
          <span>{formatIDR(data.total)}</span>
        </div>
        <div className="flex justify-between">
          <span>Tunai</span>
          <span>{formatIDR(data.received)}</span>
        </div>
        <div className="flex justify-between">
          <span>Kembali</span>
          <span>{formatIDR(data.change)}</span>
        </div>
        <hr className="my-2 border-dashed" />
        <p className="text-center">{STORE_INFO.footer}</p>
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
      {notice ? (
        <p role="status" className="mt-2 text-center text-caption text-ink-muted">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
