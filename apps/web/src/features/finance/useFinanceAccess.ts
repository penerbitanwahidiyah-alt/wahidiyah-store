import { can } from '@wahidiyah/shared';
import { useAuth } from '../../app/auth/AuthContext';

/** Organisasi aktif dan hak untuk TAMPILAN; penegakan sebenarnya di RLS dan RPC. */
export function useFinanceAccess() {
  const { context, selectedOrgId: orgId } = useAuth();
  const org = context?.memberships.find((m) => m.organization_id === orgId) ?? null;
  const canRecord = Boolean(context && orgId && can(context, orgId, 'finance.record'));
  const canView = Boolean(context && orgId && (canRecord || can(context, orgId, 'finance.view')));
  return {
    orgId,
    orgCode: org?.code ?? null,
    canRecord,
    canView,
    isSuperAdmin: context?.profile.role === 'super_admin',
  };
}
