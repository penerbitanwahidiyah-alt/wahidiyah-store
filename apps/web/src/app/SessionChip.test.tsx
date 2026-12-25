import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, renderWithAuth } from '../test/helpers';

const currentSessionStatus = vi.fn();
vi.mock('../services/finance', () => ({
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
}));

import { SessionChip } from './SessionChip';

beforeEach(() => vi.clearAllMocks());

describe('SessionChip', () => {
  it('terbuka: badge ikon+teks dan kueri memakai organisasi aktif', async () => {
    currentSessionStatus.mockResolvedValue({
      ok: true,
      status: 'open',
      openedAt: null,
      salesSessionId: null,
    });
    renderWithAuth(<SessionChip />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }));
    expect(await screen.findByText('Kas Terbuka')).toBeInTheDocument();
    expect(screen.getByText('Penjualan Tertutup')).toBeInTheDocument();
    expect(currentSessionStatus).toHaveBeenCalledWith(ORG_A);
  });

  it('tertutup: badge peringatan', async () => {
    currentSessionStatus.mockResolvedValue({
      ok: true,
      status: 'closed',
      openedAt: null,
      salesSessionId: null,
    });
    renderWithAuth(<SessionChip />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }));
    expect(await screen.findByText('Kas Tertutup')).toBeInTheDocument();
  });

  it('error atau mode Gabungan: tidak menampilkan apa pun dan tidak memuat', async () => {
    currentSessionStatus.mockResolvedValue({ ok: false, message: 'x' });
    const { unmount } = renderWithAuth(
      <SessionChip />,
      authValue({ context: kasirCtx, selectedOrgId: ORG_A }),
    );
    await waitFor(() => expect(currentSessionStatus).toHaveBeenCalled());
    expect(screen.queryByText('Kas Terbuka')).not.toBeInTheDocument();
    expect(screen.queryByText('Kas Tertutup')).not.toBeInTheDocument();
    unmount();
    currentSessionStatus.mockClear();
    renderWithAuth(<SessionChip />, authValue({ context: kasirCtx, selectedOrgId: null }));
    expect(currentSessionStatus).not.toHaveBeenCalled();
  });
});
