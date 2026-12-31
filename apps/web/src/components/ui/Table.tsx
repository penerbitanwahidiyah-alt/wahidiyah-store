import { useLayoutEffect, useRef } from 'react';
import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

/**
 * Di layar sempit setiap baris tampil sebagai kartu padat: sel pertama menjadi judul, sisanya dua
 * kolom dengan label (diambil dari judul kolom) di atas nilai, dan tombol aksi selebar kartu.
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
      // Peran tiap sel dihitung ulang setiap render; atribut lama dibuang dulu.
      let column = 0;
      let primarySet = false;
      for (const cell of row.cells) {
        for (const key of ['actions', 'primary', 'media', 'wide']) delete cell.dataset[key];
        const single = cell.colSpan === 1;
        const text = (cell.textContent ?? '').trim();
        const action = single && isAction(column) && cell.querySelector('a,button');
        let label = single ? (heads[column] ?? '') : '';

        if (action) {
          cell.dataset.actions = '';
          label = '';
        } else if (!single) {
          cell.dataset.wide = '';
        } else if (!text) {
          // Sel tanpa teks (foto, ikon) tampil tanpa label di atas judul kartu.
          cell.dataset.media = '';
          label = '';
        } else if (!primarySet) {
          // Sel bermuatan pertama (nomor, nama) menjadi judul kartu.
          cell.dataset.primary = '';
          primarySet = true;
          label = '';
        } else if (text.length > 32 || cell.querySelector('ul,dl,p')) {
          cell.dataset.wide = '';
        }
        cell.dataset.label = label;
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

/** Peran sel pada kartu kaya di layar sempit. */
export type CardRole = 'lead' | 'sub' | 'title' | 'stat' | 'hide';
export type CardTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

export function Td({
  className,
  m,
  tone,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { m?: CardRole; tone?: CardTone }) {
  return (
    <td
      className={cn('h-12 border-t border-border px-4', className)}
      data-m={m}
      data-tone={tone}
      {...rest}
    />
  );
}
