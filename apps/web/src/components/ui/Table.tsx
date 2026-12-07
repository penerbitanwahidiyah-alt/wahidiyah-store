import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

/** Tabel dengan kontainer gulir horizontal agar halaman tidak melebar (UI/UX 5.6). */
export function Table({
  className,
  bare = false,
  ...rest
}: HTMLAttributes<HTMLTableElement> & {
  /** Tanpa bingkai sendiri, untuk dibungkus Card. */ bare?: boolean;
}) {
  return (
    <div
      className={cn(
        'motion-fade-in overflow-x-auto',
        !bare && 'rounded-lg border border-border bg-surface',
      )}
    >
      <table
        className={cn(
          'w-full border-collapse text-left text-body',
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
