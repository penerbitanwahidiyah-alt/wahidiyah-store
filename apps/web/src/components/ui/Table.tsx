import { useLayoutEffect, useRef } from 'react';
import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

/**
 * Di layar sempit setiap baris tampil sebagai kartu; label tiap sel diambil dari judul kolom.
 * Di layar lebar tabel biasa dengan gulir horizontal agar halaman tidak melebar (UI/UX 5.6).
 */
export function Table({
  className,
  bare = false,
  ...rest
}: HTMLAttributes<HTMLTableElement> & {
  /** Tanpa bingkai sendiri, untuk dibungkus Card. */ bare?: boolean;
}) {
  const ref = useRef<HTMLTableElement>(null);

  // Tanpa dependensi: baris yang datang belakangan (data dimuat, filter) ikut diberi label.
  useLayoutEffect(() => {
    const table = ref.current;
    if (!table) return;
    const heads = Array.from(table.querySelectorAll('thead tr:last-child th'), (th) =>
      (th.textContent ?? '').trim(),
    );
    // Kolom aksi (judul "Aksi" atau kosong): tombol memenuhi lebar kartu, tanpa label.
    const isAction = (i: number) => heads[i] === '' || heads[i] === 'Aksi';
    for (const row of table.querySelectorAll<HTMLTableRowElement>('tbody tr, tfoot tr')) {
      let column = 0;
      for (const cell of row.cells) {
        // Sel yang melebar (colSpan) tidak punya satu judul kolom.
        const action = cell.colSpan === 1 && isAction(column) && cell.querySelector('a,button');
        if (action) cell.dataset.actions = '';
        else delete cell.dataset.actions;
        cell.dataset.label = cell.colSpan > 1 || action ? '' : (heads[column] ?? '');
        column += cell.colSpan;
      }
    }
  });

  return (
    <div
      className={cn(
        'motion-fade-in overflow-x-auto',
        !bare && 'rounded-lg border border-border bg-surface',
      )}
    >
      <table
        ref={ref}
        className={cn(
          'table-cards w-full border-collapse text-left text-body',
          '[&_tbody_tr]:transition-colors [&_tbody_tr]:duration-fast [&_tbody_tr]:ease-soft [&_tbody_tr:hover]:bg-surface-2/50',
          className,
        )}
        {...rest}
      />
    </div>
  );
}

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn('bg-surface-2 px-4 py-3 text-caption font-medium text-ink-muted', className)}
      {...rest}
    />
  );
}

export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('h-12 border-t border-border px-4', className)} {...rest} />;
}
