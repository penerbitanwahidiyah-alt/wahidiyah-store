export type CsvCell = string | number | boolean | null | undefined;

/** CSV aman: kutip bila perlu, gandakan tanda kutip, dan netralkan awalan rumus (=, +, -, @) agar tidak dieksekusi Excel. */
export function toCsv(rows: CsvCell[][]): string {
  const cell = (v: CsvCell): string => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/** Unduh di browser; BOM agar Excel membaca UTF-8. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
