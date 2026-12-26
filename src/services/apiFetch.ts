let accessToken = '';
export function setAccessToken(value: string) {
  accessToken = value.trim();
  window.dispatchEvent(new Event('aether-auth-changed'));
}
export function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
  return fetch(path, {...init, headers, cache: 'no-store'});
}
