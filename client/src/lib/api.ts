import axios from 'axios';

const rawBaseUrl = import.meta.env.VITE_API_URL || '';
export function normalizeApiBase(value: string): string {
  const base = value.trim().replace(/\/+$/, '');
  return base.endsWith('/api') ? base : base + '/api';
}
const apiBaseUrl = normalizeApiBase(rawBaseUrl);

export const api = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('hirvanta_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      const token = localStorage.getItem('hirvanta_token');
      if (!token || error.config?.headers?.Authorization !== 'Bearer ' + token) return Promise.reject(error);
      // Don't auto-redirect on login or register checks
      if (!window.location.pathname.includes('/login') && !window.location.pathname.includes('/register')) {
        const currentPath = `${window.location.pathname}${window.location.search}`;
        if (currentPath && currentPath !== '/' && currentPath !== '/login' && currentPath !== '/register') {
          try {
            sessionStorage.setItem('hirvanta_return_to', currentPath);
          } catch {
            // Ignore storage restrictions
          }
        }
        localStorage.removeItem('hirvanta_token');
        localStorage.removeItem('hirvanta_user');
        window.dispatchEvent(new CustomEvent('hirvanta:unauthorized'));
        if (window.location.pathname !== '/') {
          window.location.assign('/login');
        }
      }
    }
    return Promise.reject(error);
  }
);

