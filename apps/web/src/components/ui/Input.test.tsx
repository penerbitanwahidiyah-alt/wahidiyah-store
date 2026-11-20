import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './Input';

describe('Input', () => {
  it('mengaitkan label dengan input', () => {
    render(<Input label="Nama produk" />);
    expect(screen.getByLabelText('Nama produk')).toBeInTheDocument();
  });

  it('menampilkan error sebagai alert dan menandai invalid', () => {
    render(<Input label="Harga" error="Harga wajib diisi" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Harga wajib diisi');
    expect(screen.getByLabelText('Harga')).toHaveAttribute('aria-invalid', 'true');
  });
});
