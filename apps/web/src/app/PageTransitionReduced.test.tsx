import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type * as Motion from 'motion/react';
import { authValue, renderWithAuth, superAdminCtx, ORG_A } from '../test/helpers';
import { App } from './App';

vi.mock('motion/react', async (original) => ({
  ...(await original<typeof Motion>()),
  useReducedMotion: () => true,
}));

describe('Transisi halaman dengan reduced motion', () => {
  it('berpindah tanpa gerakan vertikal', async () => {
    renderWithAuth(<App />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }), '/produk');
    await userEvent.click(screen.getByRole('link', { name: 'Paket Bundling' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: /Paket Bundling/ })).toBeInTheDocument(),
    );
    const wrapper = document.querySelector<HTMLElement>('[data-page-transition]');
    expect(wrapper?.style.transform ?? '').not.toContain('translate');
  });
});
