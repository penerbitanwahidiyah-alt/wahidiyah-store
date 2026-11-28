import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const loadAuditLogs = vi.fn();
const loadAppSettings = vi.fn();
const setAppSetting = vi.fn();

vi.mock('../../services/finance', () => ({
  listExpenseCategories: vi.fn(async () => ({ ok: true, categories: [] })),
  createExpenseCategory: vi.fn(),
  updateExpenseCategory: vi.fn(),
}));

vi.mock('../../services/admin', () => ({
  loadVisibility: vi.fn(async () => ({ ok: true, rows: [] })),
  setVisibility: vi.fn(),
  AUDIT_PAGE_SIZE: 50,
  loadAuditLogs: (...a: unknown[]) => loadAuditLogs(...a),
  loadAppSettings: (...a: unknown[]) => loadAppSettings(...a),
  setAppSetting: (...a: unknown[]) => setAppSetting(...a),
  renameOrganization: vi.fn(),
}));

import { SettingsPage } from './SettingsPage';

const row = (id: number, action: string, extra: Record<string, unknown> = {}) => ({
  id,
  actor_id: 'u1',
  organization_id: null,
  action,
  entity_type: 'organization',
  entity_id: 'x',
  old_values: { name: 'BTWP' },
  new_values: { name: 'BTWP Event' },
  created_at: '2026-11-20T08:30:00Z',
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  loadAppSettings.mockResolvedValue({ ok: true, settings: { low_stock_threshold_default: 5 } });
  setAppSetting.mockResolvedValue({ ok: true });
  loadAuditLogs.mockResolvedValue({
    ok: true,
    rows: [
      row(2, 'organization.update'),
      row(1, 'user.create', {
        old_values: null,
        new_values: { email: 'a@b.test' },
        actor_id: null,
      }),
    ],
    hasMore: false,
    actorNames: { u1: 'Super Uji' },
  });
});

const render = () =>
  renderWithAuth(<SettingsPage />, authValue({ context: superAdminCtx, selectedOrgId: null }));

describe('SettingsPage (W-19)', () => {
  it('menampilkan lima tab dan tab Umum terpilih', () => {
    render();
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    expect(screen.getByRole('tab', { name: 'Umum' })).toHaveAttribute('aria-selected', 'true');
  });

  it('navigasi keyboard panah kanan memindahkan tab', async () => {
    render();
    screen.getByRole('tab', { name: 'Umum' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Visibilitas Publik' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('Umum: memuat nilai tersimpan dan menyimpan perubahan; menolak input tidak sah', async () => {
    render();
    const input = await screen.findByLabelText(/Ambang stok menipis/);
    await waitFor(() => expect(input).toHaveValue('5'));
    await userEvent.clear(input);
    await userEvent.type(input, '-3');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(screen.getByText(/bilangan bulat 0 sampai 1.000.000/)).toBeInTheDocument();
    expect(setAppSetting).not.toHaveBeenCalled();

    await userEvent.clear(input);
    await userEvent.type(input, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(setAppSetting).toHaveBeenCalledWith('low_stock_threshold_default', 12),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Pengaturan disimpan.');
  });

  it('Audit Log: menampilkan pelaku, aksi berlabel Indonesia, ringkasan, dan "Sistem" bila tanpa pelaku', async () => {
    render();
    await userEvent.click(screen.getByRole('tab', { name: 'Audit Log' }));
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Organisasi diubah')).toBeInTheDocument();
    expect(within(table).getByText('Super Uji')).toBeInTheDocument();
    expect(within(table).getByText('name: BTWP → BTWP Event')).toBeInTheDocument();
    expect(within(table).getByText('Sistem')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: /hapus|ubah/i })).not.toBeInTheDocument(); // hanya-baca
  });

  it('Audit Log: filter aksi memuat ulang dengan filter; muat lebih banyak memakai kursor id', async () => {
    loadAuditLogs.mockResolvedValueOnce({
      ok: true,
      rows: [row(60, 'setting.update')],
      hasMore: true,
      actorNames: { u1: 'Super Uji' },
    });
    render();
    await userEvent.click(screen.getByRole('tab', { name: 'Audit Log' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Muat lebih banyak' }));
    await waitFor(() =>
      expect(loadAuditLogs).toHaveBeenLastCalledWith({ action: undefined, before: 60 }),
    );

    await userEvent.selectOptions(screen.getByLabelText('Jenis aksi'), 'user.create');
    await waitFor(() => expect(loadAuditLogs).toHaveBeenLastCalledWith({ action: 'user.create' }));
  });

  it('Audit Log: error menampilkan tombol Coba lagi; kosong menampilkan pesan', async () => {
    loadAuditLogs.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    await userEvent.click(screen.getByRole('tab', { name: 'Audit Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');

    loadAuditLogs.mockResolvedValueOnce({ ok: true, rows: [], hasMore: false, actorNames: {} });
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('Belum ada catatan audit.')).toBeInTheDocument();
  });

  it('tab Visibilitas Publik menyebut milestone-nya; tab Kategori memuat panel kategori pengeluaran', async () => {
    render();
    await userEvent.click(screen.getByRole('tab', { name: 'Visibilitas Publik' }));
    expect(await screen.findByText(/aplikasi mobile publik/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Kategori Pengeluaran' }));
    expect(
      await screen.findByRole('heading', { name: 'Kategori pengeluaran' }),
    ).toBeInTheDocument();
  });
});
