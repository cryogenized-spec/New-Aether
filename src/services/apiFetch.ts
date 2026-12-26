let accessToken = '';
let accessOrigin = '';
let triedOrigin: string | null = null;
const BACKEND_KEY = 'aether.backendUrl';

export function setAccessToken(value: string) {
  accessToken = value.trim();
  accessOrigin = getBackendOrigin();
  triedOrigin = accessOrigin;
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
  if (getBackendOrigin() !== url.origin) { accessToken = ''; accessOrigin = ''; triedOrigin = null; }
  window.localStorage.setItem(BACKEND_KEY, url.origin);
  window.dispatchEvent(new Event('aether-auth-changed'));
}

export function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const isApi = path.startsWith('/api/');
  const base = isApi ? getBackendOrigin() : '';
  if (isApi && triedOrigin !== base) {
    triedOrigin = base;
    accessToken = base ? (window.AetherNative?.loadServerAccess?.(base) || '') : '';
    accessOrigin = base;
  }
  if (isApi && accessToken && accessOrigin === base) headers.set('Authorization', 'Bearer ' + accessToken);
  if (isApi && !base && location.hostname === 'appassets.androidplatform.net') {
    return Promise.reject(new Error('Configure your HTTPS backend in Settings → Lockbox.'));
  }
  const targetUrl = base ? `${base}${path}` : path;
  return fetch(targetUrl, { ...init, headers, cache: 'no-store', redirect: 'error' });
}

export function saveVerifiedAccessToken(): boolean {
  return !!(accessToken && accessOrigin === getBackendOrigin() && window.AetherNative?.saveServerAccess?.(accessOrigin, accessToken));
}
export function forgetAccessToken(): void {
  window.AetherNative?.clearServerAccess?.();
  setAccessToken('');
}
