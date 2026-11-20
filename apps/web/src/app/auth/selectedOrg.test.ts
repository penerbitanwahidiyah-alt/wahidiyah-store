import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, kasirCtx, superAdminCtx } from '../../test/helpers';
import { resolveSelectedOrg } from './selectedOrg';

describe('resolveSelectedOrg', () => {
  it('tanpa konteks: null', () => {
    expect(resolveSelectedOrg(null, ORG_A)).toBeNull();
  });
  it('belum memilih: organisasi pertama', () => {
    expect(resolveSelectedOrg(superAdminCtx, undefined)).toBe(ORG_A);
  });
  it('pilihan sah dipertahankan', () => {
    expect(resolveSelectedOrg(superAdminCtx, ORG_B)).toBe(ORG_B);
  });
  it('mode Gabungan hanya untuk Super Admin', () => {
    expect(resolveSelectedOrg(superAdminCtx, null)).toBeNull();
    expect(resolveSelectedOrg(kasirCtx, null)).toBe(ORG_A);
  });
  it('organisasi di luar keanggotaan jatuh ke organisasi pertama', () => {
    expect(resolveSelectedOrg(kasirCtx, ORG_B)).toBe(ORG_A);
  });
});
