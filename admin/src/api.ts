export const API_URL = (import.meta.env.VITE_API_URL ?? 'https://zeitmit-api.zeitmit.workers.dev').replace(/\/$/, '');

const KEY = 'zeitmit.admin.session';
export const session = {
  get: () => localStorage.getItem(KEY),
  set: (t: string | null) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY)),
};

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const token = session.get();
  const res = await fetch(API_URL + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.code as string | undefined;
    // Signed out, or the session isn't an admin-panel session (any more): back to the login screen.
    if (res.status === 401 || code === 'admin_login') {
      session.set(null);
      window.dispatchEvent(new Event('zeitmit:logout'));
    }
    // Two-step login isn't set up yet: the panel shows its setup page.
    if (code === '2fa_required') window.dispatchEvent(new Event('zeitmit:2fa'));
    throw Object.assign(new Error(data?.error ?? `Request failed (${res.status})`), { status: res.status, code });
  }
  return data as T;
}

/** Public image URL (listing and profile photos). Private photos go through usePhoto / PhotoLink (photo.tsx). */
export const photoSrc = (url: string) => `${API_URL}${url}`;

export const eur = (cents: number) => '€' + (cents / 100).toFixed(cents % 100 ? 2 : 0);
export const when = (unix: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(unix * 1000));
