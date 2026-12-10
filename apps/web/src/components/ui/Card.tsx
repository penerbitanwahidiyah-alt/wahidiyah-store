import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-xl border border-border bg-surface p-6 shadow-sm', className)}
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
        tone === 'dark' ? 'motion-fade-in sidebar-dark border-transparent' : 'motion-fade-in'
      }
    >
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="tabular mt-1 text-display text-ink">{value}</p>
      {note ? <p className="mt-1 text-caption text-ink-muted">{note}</p> : null}
    </Card>
  );
}
