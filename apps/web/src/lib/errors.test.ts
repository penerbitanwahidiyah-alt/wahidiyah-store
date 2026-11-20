import { describe, expect, it } from 'vitest';
import { extractAppCode, messageForAppError, messageForLoginError } from './errors';

describe('errors', () => {
  it('mengambil kode aplikasi dari pesan', () => {
    expect(extractAppCode('FORBIDDEN')).toBe('FORBIDDEN');
    expect(extractAppCode('VALIDATION_ERROR: password')).toBe('VALIDATION_ERROR');
    expect(extractAppCode('sesuatu lain')).toBeUndefined();
  });

  it('memetakan kode ke pesan Indonesia tanpa detail internal', () => {
    expect(messageForAppError({ message: 'FORBIDDEN' })).toMatch(/izin/);
    expect(messageForAppError({ code: 'CONFLICT' })).toMatch(/sudah ada/);
    expect(
      messageForAppError({ message: 'duplicate key value violates unique constraint "x"' }),
    ).toBe('Terjadi kesalahan. Coba lagi.');
  });

  it('login: pesan generik untuk kredensial salah', () => {
    expect(
      messageForLoginError({
        status: 400,
        code: 'invalid_credentials',
        message: 'Invalid login credentials',
      }),
    ).toBe('Email atau kata sandi salah.');
  });

  it('login: akun diblokir, rate limit, jaringan', () => {
    expect(messageForLoginError({ message: 'User is banned' })).toMatch(/tidak aktif/);
    expect(messageForLoginError({ status: 429 })).toMatch(/Terlalu banyak/);
    expect(messageForLoginError({ status: 0, message: 'Failed to fetch' })).toMatch(/terhubung/);
  });
});
