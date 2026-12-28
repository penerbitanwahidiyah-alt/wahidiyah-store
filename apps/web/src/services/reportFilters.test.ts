import { describe, expect, it } from 'vitest';
import { summarize } from './reportFilters';

const tx = (id: string, status: 'completed' | 'voided', total: number) => ({
  id,
  status,
  total_amount: total,
  organization_id: 'a',
  receipt_no: id,
  created_by: 'u',
  created_by_name: 'A',
  created_by_gender: null,
  created_at: '2026-12-01T18:00:00Z',
  voided_by_name: null,
  voided_at: null,
  void_reason: null,
});

describe('summarize', () => {
  it('mengikuti rumus report_sales: void tidak dihitung, hari memakai WIB', () => {
    const line = (transaction_id: string) => ({
      transaction_id,
      product_id: null,
      product_name: 'Paket',
      quantity: 2,
      subtotal: 100,
    });
    const r = summarize(
      [tx('1', 'completed', 100), tx('2', 'voided', 50)],
      [line('1'), line('2')],
      new Map(),
    );
    expect(r.summary).toEqual({
      total: 100,
      tx_count: 1,
      items_sold: 2,
      avg_per_tx: 100,
      voided_count: 1,
      voided_total: 50,
    });
    expect(r.daily).toEqual([{ day: '2026-12-02', total: 100, count: 1 }]);
    expect(r.by_category).toEqual([{ category: 'Paket Bundling', qty: 2, revenue: 100 }]);
  });
});
