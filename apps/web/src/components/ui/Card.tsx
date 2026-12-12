import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-xl border border-border bg-surface p-3 shadow-sm sm:p-6', className)}
      {...rest}
    />
  );
}

export interface MetricCardProps {
  label: string;
  value: string;
  /** Teks pendamping; selalu bersama ikon/label, bukan hanya warna (UI/UX 4.2). */
  note?: string;
  /** 'dark' = kartu sorotan (Graphite) seperti referensi desain. */
  tone?: 'default' | 'dark';
}

export function MetricCard({ label, value, note, tone = 'default' }: MetricCardProps) {
  return (
    <Card
      className={
        tone === 'dark'
          ? 'motion-fade-in sidebar-dark col-span-2 border-transparent lg:col-span-1'
          : 'motion-fade-in'
      }
    >
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="tabular mt-1 break-words text-h2 text-ink sm:text-display">{value}</p>
      {note ? <p className="mt-1 text-caption text-ink-muted">{note}</p> : null}
    </Card>
  );
}
