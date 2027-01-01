import { queryClient } from '../lib/queryClient';
import { create } from 'zustand';
import { api } from '../lib/api';

export interface User {
  id: string;
  fullName: string;
  email: string;
  role: string;
  subscriptionTier: string;
  organizationId?: string;
  avatarUrl?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setAuth: (user: User, token: string) => void;
  logout: () => void;
  checkAuth: () => Promise<void>;
}

const safeGetStorage = (key: string): string | null =>
  typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;

const safeParseUser = (): User | null => {
  const raw = safeGetStorage('hirvanta_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('hirvanta_user');
    }
    return null;
  }
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: safeParseUser(),
  token: safeGetStorage('hirvanta_token') || null,
  isAuthenticated: !!safeGetStorage('hirvanta_token'),
  isLoading: true,

  setAuth: (user, token) => {
    if (get().token !== token || get().user?.id !== user.id) {
      queryClient.clear();
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHE' });
      }
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('hirvanta_user', JSON.stringify(user));
      localStorage.setItem('hirvanta_token', token);
    }
    set({ user, token, isAuthenticated: true, isLoading: false });
  },

  logout: () => {
    queryClient.clear();
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHE' });
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('hirvanta_user');
      localStorage.removeItem('hirvanta_token');
    }
    set({ user: null, token: null, isAuthenticated: false, isLoading: false });
  },

  checkAuth: async () => {
    const token = safeGetStorage('hirvanta_token');
    if (!token) {
      get().logout();
      return;
    }

    try {
      const res = await api.get('/auth/me');
      if (get().token === token) set({ user: res.data.user, isAuthenticated: true, isLoading: false });
    } catch (error: any) {
      if (get().token !== token) return;
      if (error.response?.status === 401) get().logout();
      else set({ isLoading: false });
    }
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage || (event.key !== null && event.key !== 'hirvanta_token')) return;
    if (safeGetStorage('hirvanta_token') !== useAuthStore.getState().token) {
      queryClient.clear();
      window.location.reload();
    }
  });
  window.addEventListener('hirvanta:unauthorized', () => {
    useAuthStore.getState().logout();
  });
}
