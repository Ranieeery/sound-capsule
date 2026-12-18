import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getWrappedSession,
  patchWrappedSession,
  resetWrappedSession,
  subscribeToWrappedSession,
} from '@/lib/wrappedSession';

describe('wrappedSession', () => {
  beforeEach(() => {
    resetWrappedSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetWrappedSession();
  });

  it('stores state strictly in memory, notifies subscribers, and resets cleanly', () => {
    const setItem = vi.fn();
    const getItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem, getItem });
    vi.stubGlobal('sessionStorage', { setItem, getItem });

    const listener = vi.fn();
    const unsub = subscribeToWrappedSession(listener);

    expect(getWrappedSession()).toEqual({
      bannerDismissed: false,
      soundMuted: false,
      username: '',
      result: null,
    });

    patchWrappedSession({ bannerDismissed: true, soundMuted: true, username: 'ranieri' });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getWrappedSession()).toMatchObject({
      bannerDismissed: true,
      soundMuted: true,
      username: 'ranieri',
      result: null,
    });

    unsub();
    patchWrappedSession({ soundMuted: false });
    expect(listener).toHaveBeenCalledTimes(1);

    resetWrappedSession();
    expect(getWrappedSession().username).toBe('');
    expect(getWrappedSession().bannerDismissed).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });
});
