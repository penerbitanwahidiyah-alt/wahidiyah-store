import type { MyContext } from '@wahidiyah/shared';

/** Pilihan organisasi efektif: pilihan pengguna bila sah, jika tidak organisasi pertama. */
export function resolveSelectedOrg(
  context: MyContext | null,
  choice: string | null | undefined,
): string | null {
  if (!context) return null;
  const ids = context.memberships.map((m) => m.organization_id);
  if (choice === null && context.profile.role === 'super_admin') return null; // mode Gabungan
  if (typeof choice === 'string' && ids.includes(choice)) return choice;
  return ids[0] ?? null;
}
