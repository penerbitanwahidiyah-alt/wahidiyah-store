import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DISCLAIMER } from '../excel/buildWorkbook';

export interface PdfBlock {
  /** Judul subbagian; menjadi bookmark bertingkat. */
  title: string;
  head: string[];
  body: string[][];
  /** Indeks kolom rata kanan. */
  right?: number[];
  note?: string;
}
export interface PdfSection {
  tab: string;
  title: string;
  landscape?: boolean;
  blocks: PdfBlock[];
}

const NAVY = '#17365D';
const BLUE = '#4472C4';
const LIGHT = '#E9EFF7';
const M = 12;
const TOP = 34;
const BOTTOM = 16;

export function buildPdf(sections: PdfSection[], meta: string[]) {
  const orientation = (s: PdfSection) => (s.landscape ? 'landscape' : 'portrait');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: orientation(sections[0]!) });
  const size = () => ({
    w: doc.internal.pageSize.getWidth(),
    h: doc.internal.pageSize.getHeight(),
  });
  const page = () => doc.getCurrentPageInfo().pageNumber;
  const starts: number[] = [];
  const subs: number[][] = [];
  let y = TOP;

  sections.forEach((section, index) => {
    if (index) doc.addPage('a4', orientation(section));
    starts.push(page());
    subs.push([]);
    y = TOP;
    if (!index) {
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor('#555555');
      const lines = doc.splitTextToSize(meta.join('\n'), size().w - 2 * M) as string[];
      doc.text(lines, M, y);
      y += lines.length * 3.5 + 4;
    }
    for (const block of section.blocks) {
      // Judul subbagian tidak boleh tertinggal sendirian di dasar halaman.
      if (y > size().h - BOTTOM - 30) {
        doc.addPage('a4', orientation(section));
        y = TOP;
      }
      subs[index]!.push(page());
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(NAVY);
      doc.text(block.title, M, y + 2);
      autoTable(doc, {
        startY: y + 4,
        head: [block.head],
        body: block.body,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak', textColor: '#222222' },
        headStyles: { fillColor: NAVY, textColor: '#FFFFFF', fontStyle: 'bold' },
        alternateRowStyles: { fillColor: LIGHT },
        didParseCell: (cell) => {
          if (block.right?.includes(cell.column.index)) cell.cell.styles.halign = 'right';
        },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
      if (block.note) {
        doc.setFont('helvetica', 'italic').setFontSize(7).setTextColor('#666666');
        const lines = doc.splitTextToSize(block.note, size().w - 2 * M) as string[];
        if (y + lines.length * 3 > size().h - BOTTOM) {
          doc.addPage('a4', orientation(section));
          y = TOP;
        }
        doc.text(lines, M, y);
        y += lines.length * 3;
      }
      y += 5;
    }
  });

  doc.setFont('helvetica', 'normal').setFontSize(7);
  const disclaimer = doc.splitTextToSize(DISCLAIMER, size().w - 2 * M) as string[];
  if (y + disclaimer.length * 3 > size().h - BOTTOM) {
    doc.addPage('a4', orientation(sections.at(-1)!));
    y = TOP;
  }
  doc.setTextColor('#808080').text(disclaimer, M, y);

  // Lintasan kedua: header, tab bertautan, dan nomor halaman setelah semua halaman diketahui.
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    const { w, h } = size();
    const active = starts.reduce((found, start, i) => (start <= p ? i : found), 0);
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(NAVY);
    doc.text(`WEB KASIR · ${sections[active]!.title}`, M, 12);
    const tabWidth = (w - 2 * M) / sections.length;
    sections.forEach((s, i) => {
      const x = M + i * tabWidth;
      doc.setFillColor(i === active ? NAVY : LIGHT).setDrawColor(BLUE);
      doc.rect(x, 17, tabWidth, 9, 'FD');
      doc.setFont('helvetica', i === active ? 'bold' : 'normal').setFontSize(6.5);
      doc.setTextColor(i === active ? '#FFFFFF' : NAVY);
      const label = doc.splitTextToSize(s.tab, tabWidth - 2) as string[];
      doc.text(label, x + tabWidth / 2, label.length > 1 ? 20.8 : 22.4, { align: 'center' });
      doc.link(x, 17, tabWidth, 9, { pageNumber: starts[i]! });
    });
    doc.setDrawColor(NAVY).line(M, 26, w - M, 26);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor('#666666');
    doc.text('Laporan WEB KASIR', M, h - 8);
    doc.text(`Halaman ${p} dari ${total}`, w - M, h - 8, { align: 'right' });
  }

  sections.forEach((s, i) => {
    const parent = doc.outline.add(null, s.title, { pageNumber: starts[i]! });
    if (s.blocks.length > 1)
      s.blocks.forEach((b, j) => doc.outline.add(parent, b.title, { pageNumber: subs[i]![j]! }));
  });
  doc.setDisplayMode('fullwidth', 'continuous', 'UseOutlines');
  return doc;
}
