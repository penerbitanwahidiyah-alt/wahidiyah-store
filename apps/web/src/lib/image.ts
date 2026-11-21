export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // selaras dengan batas bucket (2 MB)
export const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Validasi di klien (UX); batas sebenarnya ditegakkan bucket dan kebijakan storage. */
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(file.type in IMAGE_TYPES)) return 'Gambar harus berformat JPG, PNG, atau WebP.';
  if (file.size > MAX_IMAGE_BYTES) return 'Ukuran gambar maksimal 2 MB.';
  if (file.size === 0) return 'Berkas gambar kosong.';
  return null;
}

export function imageExtension(mime: string): string | null {
  return IMAGE_TYPES[mime] ?? null;
}
