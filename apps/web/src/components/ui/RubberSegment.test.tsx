import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import RubberSegment from './RubberSegment';

const ITEMS = [
  { value: 'a', label: 'Satu' },
  { value: 'b', label: 'Dua' },
  { value: 'c', label: 'Tiga' },
];

const checked = () =>
  screen.getAllByRole('radio').map((r) => r.getAttribute('aria-checked') === 'true');

describe('RubberSegment', () => {
  it('menandai item terpilih dari value dan menjadikannya satu-satunya yang masuk urutan Tab', () => {
    render(<RubberSegment aria-label="Uji" items={ITEMS} value="b" />);
    expect(screen.getByRole('radiogroup', { name: 'Uji' })).toBeInTheDocument();
    expect(checked()).toEqual([false, true, false]);
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('tabindex'))).toEqual([
      '-1',
      '0',
      '-1',
    ]);
  });

  it('value yang tidak cocok: tidak ada item terpilih, item pertama tetap bisa difokus', () => {
    render(<RubberSegment aria-label="Uji" items={ITEMS} value="" />);
    expect(checked()).toEqual([false, false, false]);
    expect(screen.getAllByRole('radio')[0]).toHaveAttribute('tabindex', '0');
  });

  it('tanpa pilihan, memilih item pertama tetap memanggil onChange', async () => {
    const onChange = vi.fn();
    render(<RubberSegment aria-label="Uji" items={ITEMS} value="" onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Satu' }));
    expect(onChange).toHaveBeenCalledWith('a', 0);
  });

  it('vertikal: susunan bertumpuk dan panah atas/bawah memindahkan pilihan', async () => {
    const onChange = vi.fn();
    render(
      <RubberSegment
        aria-label="Uji"
        orientation="vertical"
        items={ITEMS}
        value="a"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Uji' }).className).toMatch(/grid-flow-row/);
    screen.getByRole('radio', { name: 'Satu' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith('b', 1);
  });

  it('horizontal tetap menjadi default dan mendukung Home/End', async () => {
    const onChange = vi.fn();
    render(<RubberSegment aria-label="Uji" items={ITEMS} value="b" onChange={onChange} />);
    expect(screen.getByRole('radiogroup', { name: 'Uji' }).className).toMatch(/grid-flow-col/);
    screen.getByRole('radio', { name: 'Dua' }).focus();
    await userEvent.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith('c', 2);
  });

  it('disabled: tidak memanggil onChange', async () => {
    const onChange = vi.fn();
    render(<RubberSegment aria-label="Uji" items={ITEMS} value="a" disabled onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Dua' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('mode tak terkendali memakai defaultValue lalu berpindah saat dipilih', async () => {
    render(<RubberSegment aria-label="Uji" items={ITEMS} defaultValue="a" />);
    expect(checked()).toEqual([true, false, false]);
    await userEvent.click(screen.getByRole('radio', { name: 'Tiga' }));
    expect(checked()).toEqual([false, false, true]);
  });
});
