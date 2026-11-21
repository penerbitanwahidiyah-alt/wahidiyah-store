import { useId } from 'react';
import { parseRupiahInput } from '@wahidiyah/shared';
import type { MinorUnits } from '@wahidiyah/shared';
import { cn } from '../../lib/cn';

export interface MoneyInputProps {
  label: string;
  /** Nilai dalam sen. 0 ditampilkan kosong agar placeholder terlihat. */
  value: MinorUnits;
  onChange: (value: MinorUnits) => void;
  error?: string;
  hint?: string;
  disabled?: boolean;
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Input rupiah utuh: hanya digit, pemisah ribuan otomatis, keyboard numerik di perangkat sentuh. */
export function MoneyInput({ label, value, onChange, error, hint, disabled }: MoneyInputProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const display = value === 0 ? '' : group(String(Math.trunc(value / 100)));
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-caption text-ink">
        {label}
      </label>
      <div
        className={cn(
          'flex h-10 items-center rounded-sm border bg-surface px-3 shadow-sm',
          error ? 'border-danger' : 'border-border-strong',
          disabled && 'bg-surface-2',
        )}
      >
        <span aria-hidden="true" className="mr-2 text-ink-muted">
          Rp
        </span>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          placeholder="0"
          className="tabular w-full bg-transparent text-body outline-none"
          value={display}
          onChange={(e) => onChange(parseRupiahInput(e.target.value))}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-caption text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-caption text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
