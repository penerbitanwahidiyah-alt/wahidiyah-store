export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // selaras dengan batas bucket receipts (5 MB)
export const RECEIPT_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** Validasi nota di klien (UX); batas sebenarnya ditegakkan bucket dan kebijakan storage. */
export function validateReceiptFile(file: { type: string; size: number }): string | null {
  if (!(file.type in RECEIPT_TYPES)) return 'Nota harus berformat JPG, PNG, WebP, atau PDF.';
  if (file.size === 0) return 'Berkas nota kosong.';
  if (file.size > MAX_RECEIPT_BYTES) return 'Ukuran nota maksimal 5 MB.';
  return null;
}
