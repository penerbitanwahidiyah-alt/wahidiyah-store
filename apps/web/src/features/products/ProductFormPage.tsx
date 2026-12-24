import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ForbiddenPage } from '../../app/pages';
import { ProductFormDialog } from './ProductFormDialog';
import { useCatalogAccess } from './useOrgGuard';

/** Rute /produk/baru dan /produk/:id, untuk akses langsung lewat URL. */
export function ProductFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const returnTo = (() => {
    const from = location.state?.from;

    if (
      typeof from === 'string' &&
      from.startsWith('/produk') &&
      !from.startsWith('/produk/baru') &&
      !/^\/produk\/[^/?]+/.test(from)
    ) {
      return from;
    }

    return '/produk';
  })();

  const { orgId, canManage } = useCatalogAccess();
  if (!canManage || !orgId) return <ForbiddenPage />;

  return (
    <ProductFormDialog
      key={`${orgId}:${id ?? 'baru'}`}
      productId={id}
      onClose={() => navigate(returnTo)}
      onSaved={() => navigate(returnTo, { replace: true })}
    />
  );
}
