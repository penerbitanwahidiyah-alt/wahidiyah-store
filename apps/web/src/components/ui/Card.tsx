import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-lg border border-border bg-surface p-5 shadow-sm', className)}
      {...rest}
    />
  );
}

export interface MetricCardProps {
  label: string;
  value: string;
  /** Teks pendamping; selalu bersama ikon/label, bukan hanya warna (UI/UX 4.2). */
  note?: string;
}

export function MetricCard({ label, value, note }: MetricCardProps) {
  return (
    <Card className="motion-fade-in">
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="tabular mt-1 text-display text-ink">{value}</p>
      {note ? <p className="mt-1 text-caption text-ink-muted">{note}</p> : null}
    </Card>
  );
}
