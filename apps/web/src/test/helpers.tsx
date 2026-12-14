import { render } from '@testing-library/react';
import type { MyContext } from '@wahidiyah/shared';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { ToastContainer } from '../components/ui/ToastContainer';
import { AuthContext } from '../app/auth/AuthContext';
import type { AuthContextValue } from '../app/auth/AuthContext';
import type { ReactNode } from 'react';

export const ORG_A = '00000000-0000-4000-8000-00000000000a';
export const ORG_B = '00000000-0000-4000-8000-00000000000b';

export const superAdminCtx: MyContext = {
  profile: { id: 's', email: 's@x.test', full_name: 'Super Uji', role: 'super_admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: ['pos.sell', 'finance.view'],
    },
    {
      organization_id: ORG_B,
      code: 'BUWP',
      name: 'BUWP',
      access_level: 'manage',
      permissions: ['pos.sell', 'finance.view'],
    },
  ],
};

export const kasirCtx: MyContext = {
  profile: { id: 'k', email: 'k@x.test', full_name: 'Kasir Uji', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: ['pos.sell'],
    },
  ],
};

export const managerCtx: MyContext = {
  profile: { id: 'm', email: 'm@x.test', full_name: 'Pengelola Uji', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: ['pos.sell', 'product.manage'],
    },
  ],
};

export const stockCtx: MyContext = {
  profile: { id: 'i', email: 'i@x.test', full_name: 'Petugas Stok', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: ['inventory.adjust'],
    },
  ],
};

const finance = (
  permissions: Array<'finance.record' | 'finance.view'>,
  access: 'manage' | 'view' = 'manage',
): MyContext => ({
  profile: { id: 'f', email: 'f@x.test', full_name: 'Petugas Keuangan', role: 'admin' },
  memberships: [
    { organization_id: ORG_A, code: 'BTWP', name: 'BTWP', access_level: access, permissions },
  ],
});
/** finance.record + finance.view */
export const financeCtx = finance(['finance.record', 'finance.view']);
/** hanya finance.view (akses view) */
export const viewerCtx = finance(['finance.view'], 'view');

const member = (permissions: string[]): MyContext => ({
  profile: { id: 'p', email: 'p@x.test', full_name: 'Kasir Uji', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP Event',
      access_level: 'manage',
      permissions: permissions as never,
    },
  ],
});
export const posCtx = member(['pos.sell']);
export const oversellCtx = member(['pos.sell', 'pos.oversell']);
export const voidCtx = member(['pos.sell', 'pos.void']);

export const counterCtx = member(['cash.count']);
/** Admin yang disetujui memakai mode Gabungan; menjual di BTWP (dengan oversell) dan BUWP. */
export const combinedCtx: MyContext = {
  profile: {
    id: 'c',
    email: 'c@x.test',
    full_name: 'Kasir Gabungan',
    role: 'admin',
    can_view_combined: true,
  },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP Event',
      access_level: 'manage',
      permissions: ['pos.sell', 'pos.oversell'],
    },
    {
      organization_id: ORG_B,
      code: 'BUWP',
      name: 'BUWP Event',
      access_level: 'manage',
      permissions: ['pos.sell'],
    },
  ],
};

export function authValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: 'ready',
    context: kasirCtx,
    mustChangePassword: false,
    offlineAuthMode: false,
    sessionExpired: false,
    selectedOrgId: ORG_A,
    setSelectedOrgId: vi.fn(),
    signIn: vi.fn(async () => ({ ok: true as const })),
    signOut: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  };
}

export function renderWithAuth(ui: ReactNode, value: AuthContextValue, route = '/') {
  return render(
    <MemoryRouter
      initialEntries={[route]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthContext.Provider value={value}>
        {ui}
        <ToastContainer />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}
