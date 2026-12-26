import type { MiddlewareHandler } from 'hono';
import type { AppEnv, AuthUser } from '../types';
import { DEFAULT_TZ } from './time';
import { fail, now } from './util';

const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The signing key. A missing or short secret stops the request instead of signing with a guessable key. */
async function key(secret: string | undefined) {
  if (!secret || secret.length < 16) fail(503, 'The server isn’t ready yet. Please try again in a minute.', 'not_ready');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const SESSION_DAYS = 30;
/** Admin panel sessions are short: 12 hours. */
export const ADMIN_SESSION_SECONDS = 12 * 3600;

type SignOpts = { scope?: AuthUser['scope']; mfa?: boolean; ttl?: number };

/** Minimal HS256 JWT. App sessions last 30 days; scoped tokens pass their own `ttl`. */
export async function signSession(user: AuthUser, secret: string, opts: SignOpts = {}) {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const claims: Record<string, unknown> = { sub: user.id, email: user.email, role: user.role, exp: now() + (opts.ttl ?? SESSION_DAYS * 86400) };
  if (opts.scope) claims.scope = opts.scope;
  if (opts.mfa) claims.mfa = true;
  const body = b64url(enc.encode(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign('HMAC', await key(secret), enc.encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(sig)}`;
}

export async function verifySession(token: string, secret: string): Promise<AuthUser | null> {
  const [h, b, s] = token.split('.');
  if (!h || !b || !s) return null;
  const k = await key(secret);
  try {
    const ok = await crypto.subtle.verify('HMAC', k, unb64url(s), enc.encode(`${h}.${b}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64url(b)));
    if (typeof p.exp !== 'number' || p.exp < now()) return null;
    return { id: p.sub, email: p.email, role: p.role, scope: p.scope, mfa: p.mfa === true };
  } catch {
    return null;
  }
}

/**
 * Signed-in requests. The token comes in the Authorization header. Only live connections (WebSocket upgrades, which
 * can't send headers) may pass it in the URL, so tokens don't end up in logs and browser history.
 * The role comes from the database, so taking admin rights away works at once.
 */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const h = c.req.header('Authorization') ?? '';
  const upgrade = c.req.header('Upgrade')?.toLowerCase() === 'websocket';
  const token = h.startsWith('Bearer ') ? h.slice(7) : upgrade ? c.req.query('token') ?? '' : '';
  const user = token ? await verifySession(token, c.env.JWT_SECRET) : null;
  if (!user) fail(401, 'Please log in again.');
  // A pending authenticator step is not a session; a live-connection ticket only opens live connections.
  if (user!.scope === 'totp' || (user!.scope === 'ws' && !upgrade)) fail(401, 'Please log in again.');
  const row = await c.env.DB.prepare('SELECT suspended, timezone, role, delete_requested_at FROM users WHERE id = ?').bind(user!.id)
    .first<{ suspended: number; timezone: string | null; role: AuthUser['role']; delete_requested_at: number | null }>();
  if (!row) fail(401, 'Account not found.');
  if (row!.delete_requested_at) fail(401, 'This account was deleted.', 'deleted');
  if (row!.suspended) fail(403, 'This account is suspended. Write to us with the contact form on the ZeitMit website.', 'suspended');
  c.set('user', { ...user!, role: row!.role, tz: row!.timezone || DEFAULT_TZ });
  await next();
};

/**
 * Admin routes: an admin-panel token (12 hours) of someone whose account is an admin now. Unless ADMIN_2FA is "off"
 * (local development), the token must have passed the authenticator step; before that only /admin/2fa (setting it up)
 * is open.
 */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = c.get('user');
  if (u.role !== 'admin' || u.scope !== 'admin') fail(403, 'Admins only. Please log in to the admin panel again.', 'admin_login');
  if (c.env.ADMIN_2FA !== 'off' && !u.mfa && !c.req.path.startsWith('/admin/2fa')) {
    fail(403, 'Set up two-step login to use the admin panel.', '2fa_required');
  }
  await next();
};
