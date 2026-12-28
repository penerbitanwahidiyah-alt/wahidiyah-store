/** Gender pengguna. Hanya atribut profil; tidak memengaruhi hak akses. */
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

export const GENDER_LABELS: Record<Gender, string> = {
  male: 'Laki-laki',
  female: 'Perempuan',
};

export const genderLabel = (gender: Gender | null | undefined): string =>
  gender ? GENDER_LABELS[gender] : 'Belum diisi';
