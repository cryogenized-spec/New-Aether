let accessToken = '';
const BACKEND_KEY = 'aether.backendUrl';

export function setAccessToken(value: string) {
  accessToken = value.trim();
  window.dispatchEvent(new Event('aether-auth-changed'));
}

export function getBackendOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(BACKEND_KEY)?.trim();
    if (saved && /^https:\/\//i.test(saved)) return saved.replace(/\/+$/, '');
  } catch { /* storage unavailable */ }
  return window.__AETHER_BACKEND_URL__?.replace(/\/+$/, '') ?? '';
}

export function setBackendOrigin(value: string): void {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Enter a trusted HTTPS server origin, without a path or credentials.');
  }
  if (getBackendOrigin() !== url.origin) accessToken = '';
  window.localStorage.setItem(BACKEND_KEY, url.origin);
  window.dispatchEvent(new Event('aether-auth-changed'));
}

export function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const isApi = path.startsWith('/api/');
  if (isApi && accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
  const base = isApi ? getBackendOrigin() : '';
  if (isApi && !base && location.hostname === 'appassets.androidplatform.net') {
    return Promise.reject(new Error('Configure your HTTPS backend in Settings → Lockbox.'));
  }
  const targetUrl = base ? `${base}${path}` : path;
  return fetch(targetUrl, { ...init, headers, cache: 'no-store', redirect: 'error' });
}
