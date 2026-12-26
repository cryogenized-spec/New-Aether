let accessToken = '';

export function setAccessToken(value: string) {
  accessToken = value.trim();
  window.dispatchEvent(new Event('aether-auth-changed'));
}

export function getBackendOrigin(): string {
  if (typeof window === 'undefined') return '';
  if (window.__AETHER_BACKEND_URL__) {
    return window.__AETHER_BACKEND_URL__.replace(/\/+$/, '');
  }
  try {
    const saved = window.localStorage.getItem('aether.backendUrl')?.trim();
    if (saved && /^https:\/\//i.test(saved)) {
      return saved.replace(/\/+$/, '');
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

export function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
  const base = path.startsWith('/api/') ? getBackendOrigin() : '';
  const targetUrl = base ? `${base}${path}` : path;
  return fetch(targetUrl, { ...init, headers, cache: 'no-store' });
}
