import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from './Switch';

describe('Switch', () => {
  it('memakai role switch dengan status aria-checked dan teks status', () => {
    render(<Switch label="Grafik penjualan" checked onChange={() => undefined} onText="Tampil" />);
    expect(screen.getByRole('switch', { name: 'Grafik penjualan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('Tampil')).toBeInTheDocument();
  });

  it('memanggil onChange dengan nilai kebalikan saat diketuk', async () => {
    const onChange = vi.fn();
    render(<Switch label="Grafik penjualan" checked={false} onChange={onChange} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Grafik penjualan' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('tidak bisa diketuk saat loading', async () => {
    const onChange = vi.fn();
    render(<Switch label="Grafik penjualan" checked={false} loading onChange={onChange} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Grafik penjualan' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
