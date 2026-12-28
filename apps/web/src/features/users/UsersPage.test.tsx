import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, ORG_B, authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const loadUsers = vi.fn();
const adminAction = vi.fn();
const setMemberAccess = vi.fn();
const setCombinedAccess = vi.fn();
const setUserGender = vi.fn();

vi.mock('../../services/users', () => ({
  loadUsers: (...a: unknown[]) => loadUsers(...a),
  adminAction: (...a: unknown[]) => adminAction(...a),
  setMemberAccess: (...a: unknown[]) => setMemberAccess(...a),
  setCombinedAccess: (...a: unknown[]) => setCombinedAccess(...a),
  setUserGender: (...a: unknown[]) => setUserGender(...a),
}));

import { UsersPage } from './UsersPage';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const data = {
  ok: true as const,
  admins: [
    {
      id: USER_ID,
      email: 'budi@x.test',
      full_name: 'Budi',
      is_active: true,
      can_view_combined: false,
    },
  ],
  members: [
    {
      user_id: USER_ID,
      organization_id: ORG_A,
      access_level: 'manage' as const,
      permissions: ['pos.sell' as const],
    },
  ],
  orgs: [
    { id: ORG_A, code: 'BTWP', name: 'BTWP' },
    { id: ORG_B, code: 'BUWP', name: 'BUWP' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  loadUsers.mockResolvedValue(data);
  adminAction.mockResolvedValue({ ok: true });
  setMemberAccess.mockResolvedValue({ ok: true });
  setCombinedAccess.mockResolvedValue({ ok: true });
  setUserGender.mockResolvedValue({ ok: true });
});

const render = () =>
  renderWithAuth(<UsersPage />, authValue({ context: superAdminCtx, selectedOrgId: null }));

describe('UsersPage (W-17)', () => {
  it('menampilkan Admin beserta akses per organisasi dan status dengan ikon+teks', async () => {
    render();
    expect(await screen.findByText('Budi')).toBeInTheDocument();
    expect(screen.getByText('BTWP: Kelola')).toBeInTheDocument();
    expect(screen.getByText('Aktif')).toBeInTheDocument();
  });

  it('membuat akun: validasi lalu memanggil Edge Function tanpa mengembalikan sandi', async () => {
    render();
    await screen.findByText('Budi');
    await userEvent.click(screen.getByRole('button', { name: /Admin baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buat akun' }));
    expect(within(dialog).getByText('Masukkan email yang valid.')).toBeInTheDocument();
    expect(adminAction).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Nama lengkap'), 'Siti');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'siti@x.test');
    await userEvent.type(
      within(dialog).getByLabelText('Kata sandi sementara'),
      'sandi-sementara-1',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buat akun' }));
    await waitFor(() =>
      expect(adminAction).toHaveBeenCalledWith({
        action: 'create',
        email: 'siti@x.test',
        full_name: 'Siti',
        password: 'sandi-sementara-1',
      }),
    );
  });

  it('gender: profil lama tampil Belum diisi; detail menyimpan lewat setUserGender', async () => {
    render();
    await screen.findByText('Budi');
    expect(screen.getByText('Belum diisi')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Detail' }));
    const dialog = screen.getByRole('dialog');
    const select = within(dialog).getByLabelText('Gender');
    expect(within(select).getAllByRole('option')).toHaveLength(3); // placeholder + 2 pilihan
    await userEvent.selectOptions(select, 'female');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(setUserGender).toHaveBeenCalledWith(USER_ID, 'female'));
  });

  it('atur akses: hanya organisasi yang berubah dikirim ke set_member_access', async () => {
    render();
    await screen.findByText('Budi');
    await userEvent.click(screen.getByRole('button', { name: 'Atur akses' }));
    const dialog = screen.getByRole('dialog');
    const buwp = within(dialog).getByRole('group', { name: 'BUWP' });
    await userEvent.selectOptions(within(buwp).getByRole('combobox'), 'view');
    await userEvent.click(within(buwp).getByLabelText('Melihat laporan'));
    // izin tulis tidak dapat dicentang pada akses view
    expect(within(buwp).getByLabelText(/Melakukan penjualan/)).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(setMemberAccess).toHaveBeenCalledTimes(1));
    expect(setMemberAccess).toHaveBeenCalledWith(USER_ID, ORG_B, 'view', ['report.view']);
  });

  it('menonaktifkan akun meminta konfirmasi lalu memanggil set_active', async () => {
    render();
    await screen.findByText('Budi');
    await userEvent.click(screen.getByRole('button', { name: 'Nonaktifkan' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/riwayat data tetap tersimpan/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Nonaktifkan' }));
    await waitFor(() =>
      expect(adminAction).toHaveBeenCalledWith({
        action: 'set_active',
        user_id: USER_ID,
        is_active: false,
      }),
    );
  });

  it('akses mode Gabungan: diizinkan lewat set_combined_access lalu data dimuat ulang', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Izinkan Gabungan' }));
    await waitFor(() => expect(setCombinedAccess).toHaveBeenCalledWith(USER_ID, true));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Akses mode Gabungan Budi diizinkan.',
    );
    expect(loadUsers).toHaveBeenCalledTimes(2);
  });

  it('akun yang sudah diizinkan ditandai badge Gabungan dan dapat dicabut', async () => {
    loadUsers.mockResolvedValue({
      ...data,
      admins: [{ ...data.admins[0]!, can_view_combined: true }],
    });
    render();
    expect(await screen.findByText('Gabungan')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cabut Gabungan' }));
    await waitFor(() => expect(setCombinedAccess).toHaveBeenCalledWith(USER_ID, false));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Akses mode Gabungan Budi dicabut.',
    );
  });

  it('kegagalan server saat mengubah akses Gabungan ditampilkan', async () => {
    setCombinedAccess.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Izinkan Gabungan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });

  it('menampilkan error dengan tombol Coba lagi bila gagal memuat', async () => {
    loadUsers.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });
});
