import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

describe('Button', () => {
  it('memanggil onClick saat diklik', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Simpan</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('memblokir klik dan menandai busy saat loading (anti klik ganda)', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Selesaikan
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Selesaikan' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('tidak memanggil onClick saat disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Bayar
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Bayar' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
