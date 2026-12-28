// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildPdf } from './buildPdf';

describe('buildPdf', () => {
  it('setiap bagian mulai di halaman baru, bertab, dan punya bookmark', () => {
    const block = (title: string, rows: number) => ({
      title,
      head: ['A', 'B'],
      body: Array.from({ length: rows }, (_, i) => [String(i), 'x']),
    });
    const doc = buildPdf(
      [
        { tab: 'Satu', title: 'Satu', blocks: [block('Panjang', 80)] },
        { tab: 'Dua', title: 'Dua', landscape: true, blocks: [block('Pendek', 2)] },
      ],
      ['Periode: uji'],
    );
    const raw = doc.output();
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThanOrEqual(3);
    expect(raw).toContain('/Outlines');
    expect(raw.match(/\/Subtype \/Link/g)).toHaveLength(pages * 2);
    expect(raw).toContain(`Halaman ${pages} dari ${pages}`);
  });
});
