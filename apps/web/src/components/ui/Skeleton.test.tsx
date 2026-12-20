import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Skeleton } from './Skeleton';

describe('Skeleton', () => {
  it('blok bawaan: dekoratif (aria-hidden), memakai token, className pemanggil diteruskan', () => {
    const { container } = render(<Skeleton className="h-28" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el).toHaveClass('skeleton', 'motion-fade-in', 'bg-surface-2', 'rounded-md', 'h-28');
    expect(el).not.toHaveClass('animate-pulse');
  });

  it('variant circle membulat dan text bertinggi satu baris', () => {
    const { container } = render(
      <>
        <Skeleton variant="circle" className="h-10 w-10" />
        <Skeleton variant="text" />
      </>,
    );
    const [circle, text] = Array.from(container.children);
    expect(circle).toHaveClass('rounded-full', 'h-10', 'w-10');
    expect(text).toHaveClass('h-4', 'rounded-sm');
  });

  it('text dengan lines: jumlah baris sesuai dan baris terakhir lebih pendek', () => {
    const { container } = render(<Skeleton variant="text" lines={3} className="max-w-xs" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute('aria-hidden', 'true');
    expect(wrapper).toHaveClass('max-w-xs');
    const rows = Array.from(wrapper.children);
    expect(rows).toHaveLength(3);
    expect(rows[0]).not.toHaveClass('w-2/3');
    expect(rows[2]).toHaveClass('w-2/3');
  });

  it('lines diabaikan untuk satu baris dan variant selain text', () => {
    const { container } = render(
      <>
        <Skeleton variant="text" lines={1} />
        <Skeleton lines={4} className="h-8" />
      </>,
    );
    expect(container.children).toHaveLength(2);
    for (const el of Array.from(container.children)) expect(el.children).toHaveLength(0);
  });
});
