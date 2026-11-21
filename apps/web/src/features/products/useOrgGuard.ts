import { can } from '@wahidiyah/shared';
import { useAuth } from '../../app/auth/AuthContext';

/** Organisasi aktif dan hak kelola produk untuk TAMPILAN; penegakan sebenarnya di RLS. */
export function useCatalogAccess() {
  const { context, selectedOrgId } = useAuth();
  const org = context?.memberships.find((m) => m.organization_id === selectedOrgId) ?? null;
  const canManage = Boolean(
    context && selectedOrgId && can(context, selectedOrgId, 'product.manage'),
  );
  return { orgId: selectedOrgId, orgCode: org?.code ?? null, canManage };
}
