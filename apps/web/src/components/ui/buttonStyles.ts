
import { cn } from '../../lib/cn';
export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'destructive';

export type ButtonSize = 'md' | 'lg' | 'icon';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg hover:bg-primary/90',
  secondary: 'bg-surface text-ink border border-border-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-ink hover:bg-surface-2',
  destructive: 'bg-surface text-danger border border-danger/40 hover:bg-danger-soft',
};

const sizes: Record<ButtonSize, string> = {
  md: 'h-10 px-4',
  lg: 'h-12 px-6 text-body-lg',
  icon: 'h-[44px] w-[44px] p-0',
};

/** Kelas tombol bersama: Button dan ButtonLink harus selalu tampil sama. */
export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-full font-medium',
    'transition-[color,background-color,border-color,opacity,transform] duration-fast ease-soft',
    'enabled:active:scale-[0.98] motion-reduce:enabled:active:scale-100',
    'disabled:cursor-not-allowed disabled:opacity-40',
    variants[variant],
    sizes[size],
    className,
  );
}
