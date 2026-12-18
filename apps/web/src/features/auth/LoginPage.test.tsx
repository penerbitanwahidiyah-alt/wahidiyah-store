import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { authValue, renderWithAuth } from '../../test/helpers';
import { LoginPage } from './LoginPage';

describe('LoginPage (W-01)', () => {
  it('tidak ada tombol registrasi', () => {
    renderWithAuth(<LoginPage />, authValue({ status: 'signed_out', context: null }));
    expect(
      screen.queryByRole('button', { name: /daftar|registrasi/i }),
    ).not.toBeInTheDocument();  });

    it('validasi inline tanpa memanggil signIn', async () => {
      const user = userEvent.setup();
      const signIn = vi.fn();
    
      renderWithAuth(
        <LoginPage />,
        authValue({ status: 'signed_out', context: null, signIn }),
      );
    
      const submitButton = screen.getByRole('button', { name: 'Masuk' });
    
      // Email kosong atau tidak valid.
      await user.click(submitButton);
    
      expect(
        screen.getByText('Masukkan alamat email yang valid.'),
      ).toBeInTheDocument();
    
      expect(signIn).not.toHaveBeenCalled();
    
      // Email valid, tetapi password kosong.
      await user.type(screen.getByLabelText('ALAMAT EMAIL'), 'a@b.test');
      await user.click(submitButton);
    
      expect(
        screen.getByText('Kata sandi wajib diisi.'),
      ).toBeInTheDocument();
    
      expect(signIn).not.toHaveBeenCalled();
    });

  it('menampilkan pesan generik saat gagal', async () => {
    const signIn = vi.fn(async () => ({
      ok: false as const,
      message: 'Email atau kata sandi salah.',
    }));
    renderWithAuth(<LoginPage />, authValue({ status: 'signed_out', context: null, signIn }));
    await userEvent.type(screen.getByLabelText('ALAMAT EMAIL'), 'a@b.test');
    await userEvent.type(screen.getByLabelText('Kata sandi'), 'salah-salah');
    await userEvent.click(screen.getByRole('button', { name: 'Masuk' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Email atau kata sandi salah.'),
    );
    expect(signIn).toHaveBeenCalledWith('a@b.test', 'salah-salah');
  });
});
