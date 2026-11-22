import { describe, expect, it } from 'vitest';
import {
  extractAppCode,
  messageForAppError,
  messageForDbError,
  messageForLoginError,
} from './errors';

describe('errors', () => {
  it('mengambil kode aplikasi dari pesan', () => {
    expect(extractAppCode('FORBIDDEN')).toBe('FORBIDDEN');
    expect(extractAppCode('VALIDATION_ERROR: password')).toBe('VALIDATION_ERROR');
    expect(extractAppCode('sesuatu lain')).toBeUndefined();
  });

  it('kode keuangan dikenali dan dipetakan ke pesan khusus', () => {
    for (const code of [
      'SESSION_CLOSED',
      'SESSION_ALREADY_OPEN',
      'ALLOCATION_MISMATCH',
      'INSUFFICIENT_FUND',
      'FUND_NOT_ALLOWED',
      'ALREADY_REVERSED',
    ]) {
      expect(extractAppCode(code)).toBe(code);
      expect(messageForAppError({ message: code })).not.toBe('Terjadi kesalahan. Coba lagi.');
    }
    expect(messageForAppError({ message: 'SESSION_CLOSED' })).toMatch(/Kas belum dibuka/);
    expect(messageForAppError({ message: 'INSUFFICIENT_FUND' })).toMatch(/Saldo sumber dana/);
  });

  it('INSUFFICIENT_STOCK dikenali dan dipetakan', () => {
    expect(extractAppCode('INSUFFICIENT_STOCK')).toBe('INSUFFICIENT_STOCK');
    expect(messageForAppError({ message: 'INSUFFICIENT_STOCK' })).toMatch(/Stok tidak mencukupi/);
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

describe('messageForDbError', () => {
  it('memetakan kode SQLSTATE umum', () => {
    expect(
      messageForDbError({
        code: '23505',
        message: 'duplicate key value violates "products_org_name_key"',
      }),
    ).toBe('Nama sudah digunakan di organisasi ini.');
    expect(messageForDbError({ code: '23503' })).toMatch(/tidak valid/);
    expect(messageForDbError({ code: '23514' })).toMatch(/aturan/);
    expect(messageForDbError({ code: '42501' })).toMatch(/izin/);
  });
  it('RLS tanpa kode tetap dikenali; lainnya generik tanpa detail internal', () => {
    expect(
      messageForDbError({
        message: 'new row violates row-level security policy for table "products"',
      }),
    ).toMatch(/izin/);
    expect(messageForDbError({ message: 'sesuatu aneh di tabel products' })).toBe(
      'Terjadi kesalahan. Coba lagi.',
    );
  });
});
