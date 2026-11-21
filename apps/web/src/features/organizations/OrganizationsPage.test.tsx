import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, ORG_B, authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const loadUsers = vi.fn();
const renameOrganization = vi.fn();

vi.mock('../../services/users', () => ({
  loadUsers: (...a: unknown[]) => loadUsers(...a),
  adminAction: vi.fn(),
  setMemberAccess: vi.fn(),
}));
vi.mock('../../services/admin', () => ({
  renameOrganization: (...a: unknown[]) => renameOrganization(...a),
}));

import { OrganizationsPage } from './OrganizationsPage';

const data = {
  ok: true as const,
  admins: [{ id: 'u1', email: 'b@x.test', full_name: 'Budi', is_active: true }],
  members: [
    { user_id: 'u1', organization_id: ORG_A, access_level: 'manage' as const, permissions: [] },
  ],
  orgs: [
    { id: ORG_A, code: 'BTWP', name: 'BTWP' },
    { id: ORG_B, code: 'BUWP', name: 'BUWP' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  loadUsers.mockResolvedValue(data);
  renameOrganization.mockResolvedValue({ ok: true });
});

const render = () =>
  renderWithAuth(<OrganizationsPage />, authValue({ context: superAdminCtx, selectedOrgId: null }));

describe('OrganizationsPage (W-18)', () => {
  it('menampilkan kedua organisasi, Admin yang punya akses, dan status sesi kas yang belum tersedia', async () => {
    render();
    expect(await screen.findByText('Budi: Kelola')).toBeInTheDocument();
    expect(screen.getAllByText('Belum ada')).toHaveLength(1); // BUWP tanpa Admin
    expect(screen.getAllByText('Tersedia di Milestone 7')).toHaveLength(2);
  });

  it('mengubah nama: validasi, lalu memanggil service dengan nama yang dipangkas', async () => {
    render();
    await screen.findByText('Budi: Kelola');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ubah nama' })[0]!);
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Nama tampilan');
    await userEvent.clear(input);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText(/Nama wajib diisi/)).toBeInTheDocument();
    expect(renameOrganization).not.toHaveBeenCalled();

    await userEvent.type(input, '  BTWP Event  ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(renameOrganization).toHaveBeenCalledWith(ORG_A, 'BTWP Event'));
    expect(await screen.findByRole('status')).toHaveTextContent('tercatat di audit log');
  });

  it('kode organisasi tidak dapat diubah (hanya nama)', async () => {
    render();
    await screen.findByText('Budi: Kelola');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ubah nama' })[0]!);
    expect(screen.queryByLabelText('Kode')).not.toBeInTheDocument();
    expect(screen.getByText(/tidak dapat diubah/)).toBeInTheDocument();
  });

  it('error pemanggilan service ditampilkan di dialog', async () => {
    renameOrganization.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    await screen.findByText('Budi: Kelola');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ubah nama' })[0]!);
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Nama tampilan');
    await userEvent.type(input, ' Baru');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(await within(dialog).findByText(/tidak memiliki izin/)).toBeInTheDocument();
  });
});
