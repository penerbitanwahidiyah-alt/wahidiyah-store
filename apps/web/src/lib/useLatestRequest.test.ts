import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useLatestRequest } from './useLatestRequest';

describe('useLatestRequest', () => {
  it('hanya permintaan terbaru yang dianggap current', () => {
    const { result } = renderHook(() => useLatestRequest());
    const first = result.current();
    const second = result.current();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('permintaan dianggap basi setelah unmount', () => {
    const { result, unmount } = renderHook(() => useLatestRequest());
    const req = result.current();
    expect(req()).toBe(true);
    unmount();
    expect(req()).toBe(false);
  });
});
