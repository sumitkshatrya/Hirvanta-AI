import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, normalizeApiBase } from '../src/lib/api';
import { queryClient } from '../src/lib/queryClient';
import { useAuthStore } from '../src/store/useAuthStore';

const user = { id: 'one', fullName: 'Test', email: 'test@example.com', role: 'user', subscriptionTier: 'free' };

describe('Session boundaries', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthStore.getState().logout();
  });

  it('drops cached records on account replacement and logout', () => {
    const { setAuth, logout } = useAuthStore.getState();
    setAuth(user, 'a');
    queryClient.setQueryData(['profile'], user);
    setAuth({ ...user, id: 'two' }, 'b');
    expect(queryClient.getQueryData(['profile'])).toBeUndefined();
    queryClient.setQueryData(['profile'], user);
    logout();
    expect(queryClient.getQueryData(['profile'])).toBeUndefined();
  });

  it('preserves sessions on network failure but clears rejected credentials', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'a', setItem: vi.fn(), removeItem: vi.fn() });
    const { setAuth, checkAuth } = useAuthStore.getState();
    setAuth(user, 'a');
    vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce({ response: { status: 401 } });
    await checkAuth();
    expect(useAuthStore.getState().token).toBe('a');
    await checkAuth();
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('uses a single API suffix', () => {
    expect(normalizeApiBase('')).toBe('/api');
    expect(normalizeApiBase('https://example.org/api/')).toBe('https://example.org/api');
    expect(normalizeApiBase('https://example.org/')).toBe('https://example.org/api');
  });
});
