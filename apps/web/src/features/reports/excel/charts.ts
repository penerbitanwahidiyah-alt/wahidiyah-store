export interface Bar {
  label: string;
  value: number;
}

/** Grafik batang horizontal sebagai PNG (ExcelJS tidak membuat grafik asli). */
export function barChartPng(title: string, bars: Bar[], canvas = document.createElement('canvas')) {
  const width = 1300;
  const row = 34;
  canvas.width = width;
  canvas.height = 70 + Math.max(1, bars.length) * row;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, width, canvas.height);
  g.fillStyle = '#17365D';
  g.font = 'bold 26px Arial';
  g.fillText(title, 10, 34);
  g.font = '20px Arial';
  const max = Math.max(1, ...bars.map((b) => b.value));
  if (!bars.length) g.fillText('Tidak ada data.', 10, 80);
  bars.forEach((b, i) => {
    const y = 58 + i * row;
    g.fillStyle = '#17365D';
    g.fillText(b.label.slice(0, 24), 10, y + 20);
    g.fillStyle = '#4472C4';
    const length = (b.value / max) * 760;
    g.fillRect(290, y, length, 26);
    g.fillStyle = '#17365D';
    g.fillText(`Rp${b.value.toLocaleString('id-ID')}`, 300 + length, y + 20);
  });
  return {
    base64: canvas.toDataURL('image/png'),
    width: 660,
    height: (660 * canvas.height) / width,
  };
}
