import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const loadAppSettings = vi.fn();
const setAppSetting = vi.fn();
const loadMfaState = vi.fn();
const removeTotp = vi.fn();

vi.mock('../../services/admin', () => ({
  loadAppSettings: (...a: unknown[]) => loadAppSettings(...a),
  setAppSetting: (...a: unknown[]) => setAppSetting(...a),
}));

vi.mock('../../services/security', () => ({
  loadMfaState: (...a: unknown[]) => loadMfaState(...a),
  removeTotp: (...a: unknown[]) => removeTotp(...a),
  enrollTotp: vi.fn(async () => ({
    ok: true,
    enrollment: { factorId: 'f-new', qrCode: 'data:image/svg+xml;utf8,<svg/>', secret: 'ABCDEF' },
  })),
  verifyTotp: vi.fn(async () => ({ ok: true })),
  cancelEnrollment: vi.fn(async () => undefined),
}));

import { SessionSecurityPanel } from './SessionSecurityPanel';

const noFactor = {
  ok: true,
  state: { currentLevel: 'aal1', nextLevel: 'aal1', factors: [] },
};
const aal2 = {
  ok: true,
  state: { currentLevel: 'aal2', nextLevel: 'aal2', factors: [{ id: 'f1', friendlyName: null }] },
};

const render = () =>
  renderWithAuth(
    <SessionSecurityPanel />,
    authValue({ context: superAdminCtx, selectedOrgId: null }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  loadAppSettings.mockResolvedValue({ ok: true, settings: {} });
  setAppSetting.mockResolvedValue({ ok: true });
  loadMfaState.mockResolvedValue(noFactor);
  removeTotp.mockResolvedValue({ ok: true });
});

describe('SessionSecurityPanel', () => {
  it('menyebut kebijakan kata sandi 10 karakter dan Supabase Auth', async () => {
    render();
    expect(await screen.findByText(/10 karakter/)).toBeInTheDocument();
    expect(screen.getByText(/konfigurasi Supabase Auth/)).toBeInTheDocument();
  });

  it('tanpa faktor: tombol Aktifkan MFA membuka pendaftaran dengan kode QR', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Aktifkan MFA' }));
    expect(await screen.findByAltText(/Kode QR/)).toBeInTheDocument();
    expect(screen.getByText('ABCDEF')).toBeInTheDocument();
  });

  it('wajib MFA tidak dapat dinyalakan bila akun belum AAL2 dengan faktor', async () => {
    render();
    const sw = await screen.findByRole('switch', { name: /Wajibkan MFA/ });
    await waitFor(() => expect(sw).toBeDisabled());
    expect(setAppSetting).not.toHaveBeenCalled();
  });

  it('dengan faktor dan AAL2: sakelar wajib MFA menyimpan pengaturan', async () => {
    loadMfaState.mockResolvedValue(aal2);
    render();
    const sw = await screen.findByRole('switch', { name: /Wajibkan MFA/ });
    await waitFor(() => expect(sw).toBeEnabled());
    await userEvent.click(sw);
    await waitFor(() =>
      expect(setAppSetting).toHaveBeenCalledWith('require_mfa_super_admin', true),
    );
  });

  it('batas tidak aktif: menolak nilai di luar 0 atau 5..1440, menyimpan nilai sah', async () => {
    render();
    const input = await screen.findByLabelText(/Keluar otomatis/);
    await waitFor(() => expect(input).toBeEnabled());
    await userEvent.clear(input);
    await userEvent.type(input, '3');
    await userEvent.click(screen.getAllByRole('button', { name: 'Simpan' })[0]!);
    expect(screen.getByText(/0 \(nonaktif\) atau 5 sampai 1440/)).toBeInTheDocument();
    expect(setAppSetting).not.toHaveBeenCalled();

    await userEvent.clear(input);
    await userEvent.type(input, '30');
    await userEvent.click(screen.getAllByRole('button', { name: 'Simpan' })[0]!);
    await waitFor(() => expect(setAppSetting).toHaveBeenCalledWith('idle_timeout_minutes', 30));
  });

  it('Nonaktifkan MFA: aktif hanya bila AAL2 dan tidak sedang diwajibkan', async () => {
    loadMfaState.mockResolvedValue(aal2);
    loadAppSettings.mockResolvedValue({ ok: true, settings: { require_mfa_super_admin: true } });
    render();
    const btn = await screen.findByRole('button', { name: 'Nonaktifkan MFA' });
    expect(btn).toBeDisabled();
  });
});
