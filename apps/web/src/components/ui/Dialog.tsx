import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Dialog konfirmasi kritis (mis. tutup kas) tidak boleh tertutup oleh Esc/klik latar. */
  dismissible?: boolean;
  wide?: boolean;
}

/** Dialog berbasis elemen <dialog> native: fokus terperangkap dan Esc ditangani browser. */
export function Dialog({ open, title, onClose, children, dismissible = true, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Fallback atribut untuk lingkungan tanpa showModal (mis. jsdom pada pengujian).
    if (open && !el.open) {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
    }
    if (!open && el.open) {
      if (typeof el.close === 'function') el.close();
      else el.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (dismissible && e.target === ref.current) onClose();
      }}
      className={cn(
        'rounded-xl border border-border bg-surface p-6 shadow-lg backdrop:bg-black/40',
        wide ? 'w-[760px]' : 'w-[480px]',
        'max-w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto',
        // Ponsel: lembar dari bawah, mudah dijangkau ibu jari.
        'max-sm:mx-0 max-sm:mb-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-b-none max-sm:p-4',
        'max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]',
      )}
    >
      <h2 id="dialog-title" className="mb-4 text-h2">
        {title}
      </h2>
      {children}
    </dialog>
  );
}
