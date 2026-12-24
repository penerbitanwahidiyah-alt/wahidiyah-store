import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { authValue, renderWithAuth, superAdminCtx, ORG_A } from '../test/helpers';
import { App } from './App';

let navigate: NavigateFunction;
function Probe() {
  navigate = useNavigate();
  return null;
}

function setup() {
  renderWithAuth(
    <>
      <App />
      <Probe />
    </>,
    authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
    '/produk',
  );
  return { sidebar: document.querySelector('aside'), topbar: screen.getByRole('banner') };
}

const wrappers = () => document.querySelectorAll('[data-page-transition]');

async function expectPage(heading: RegExp) {
  await waitFor(
    () => {
      expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
      expect(wrappers()).toHaveLength(1);
    },
    { timeout: 2000 },
  );
}

function expectShell(shell: ReturnType<typeof setup>) {
  expect(document.querySelector('aside')).toBe(shell.sidebar);
  expect(screen.getByRole('banner')).toBe(shell.topbar);
  expect(wrappers()[0]?.contains(shell.topbar)).toBe(false);
}

describe('Transisi Produk <-> Paket Bundling', () => {
  it('dua arah lewat tombol, Back, dan Forward tanpa memasang ulang shell', async () => {
    const shell = setup();
    await userEvent.click(screen.getByRole('link', { name: 'Paket Bundling' }));
    await expectPage(/Paket Bundling/);
    expectShell(shell);

    await userEvent.click(screen.getByRole('link', { name: 'Kembali ke Produk' }));
    await expectPage(/^Produk/);
    expectShell(shell);

    act(() => void navigate(-1));
    await expectPage(/Paket Bundling/);
    act(() => void navigate(1));
    await expectPage(/^Produk/);
    expectShell(shell);
  });

  it('navigasi cepat berakhir di halaman terakhir', async () => {
    const shell = setup();
    for (const path of ['/produk/paket', '/produk', '/produk/paket', '/produk', '/produk/paket']) {
      act(() => void navigate(path));
    }
    await expectPage(/Paket Bundling/);
    expectShell(shell);
  });
});
