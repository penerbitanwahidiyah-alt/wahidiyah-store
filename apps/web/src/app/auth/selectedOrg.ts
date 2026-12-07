import { canUseCombined } from '@wahidiyah/shared';
import type { MyContext } from '@wahidiyah/shared';

/** Pilihan organisasi efektif: pilihan pengguna bila sah, jika tidak organisasi pertama. */
export function resolveSelectedOrg(
  context: MyContext | null,
  choice: string | null | undefined,
): string | null {
  if (!context) return null;
  const ids = context.memberships.map((m) => m.organization_id);
  if (choice === null && canUseCombined(context)) return null; // mode Gabungan (Super Admin atau disetujui)
  if (typeof choice === 'string' && ids.includes(choice)) return choice;
  return ids[0] ?? null;
}
