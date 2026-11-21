import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MoneyInput } from './MoneyInput';

function Harness({ onValue }: { onValue: (v: number) => void }) {
  const [v, setV] = useState(0);
  return (
    <MoneyInput
      label="Harga"
      value={v}
      onChange={(x) => {
        setV(x);
        onValue(x);
      }}
    />
  );
}

describe('MoneyInput', () => {
  it('memformat ribuan saat mengetik dan melaporkan nilai dalam sen', async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText('Harga');
    await userEvent.type(input, '1500000');
    expect(input).toHaveValue('1.500.000');
    expect(onValue).toHaveBeenLastCalledWith(150_000_000);
  });

  it('mengabaikan karakter non-digit', async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText('Harga');
    await userEvent.type(input, 'Rp 7a5,0');
    expect(input).toHaveValue('750');
  });

  it('menampilkan error sebagai alert', () => {
    render(<MoneyInput label="Harga" value={0} onChange={() => undefined} error="Wajib diisi" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Wajib diisi');
    expect(screen.getByLabelText('Harga')).toHaveAttribute('aria-invalid', 'true');
  });
});
