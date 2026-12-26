import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { signSession, verifySession } from '../lib/auth';
import { adminLoginStep, adminToken, checkSecondFactor } from '../lib/admin2fa';
import { sendLoginEmail } from '../lib/notify';
import { clientKey, hit, hits } from '../lib/ratelimit';
import { digits, fail, newId, now, safeEqual, sha256 } from '../lib/util';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Login limits, per hour. A code has 5 tries, and on top of that an address can't get more than 10 wrong codes an hour
 * however many new codes are asked for, so guessing a 6-digit code would take years. Per network (hashed IP) limits
 * stop one script from sending codes to many addresses and using up the email quota.
 */
const CODES_PER_EMAIL = 6;
const CODES_PER_NETWORK = 20;
const WRONG_PER_EMAIL = 10;
const WRONG_PER_NETWORK = 30;
const WRONG_2FA = 10;

export const auth = new Hono<AppEnv>();

/** Step 1: email a 6-digit login code. */
auth.post('/request-code', async (c) => {
  const { email: raw } = await c.req.json<{ email?: string }>();
  const email = (raw ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, 'Enter a valid email address.');

  const recent = await c.env.DB.prepare('SELECT expires_at FROM login_codes WHERE email = ?').bind(email).first<{ expires_at: number }>();
  if (recent && recent.expires_at - 600 + 30 > now()) fail(429, 'Please wait 30 seconds before asking for a new code.');

  const net = await clientKey(c);
  if (net && (await hit(c.env, `code:net:${net}`, CODES_PER_NETWORK))) fail(429, 'Too many login codes from your network. Please try again in an hour.', 'rate_limited');
  if (net && (await hit(c.env, `code:email:${await sha256(email)}`, CODES_PER_EMAIL))) fail(429, 'Too many codes for this address. Please try again in an hour.', 'rate_limited');

  const code = digits(6);
  await c.env.DB.prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)')
    .bind(email, await sha256(email + ':' + code), now() + 600)
    .run();

  const sent = await sendLoginEmail(c.env, email, code);
  if (sent) return c.json({ sent: true });
  if (c.env.DEV_LOGIN_CODES === 'true') return c.json({ sent: false, devCode: code });
  fail(409, 'Email login isn’t available right now. Please try again later.');
});

/**
 * Step 2: exchange the code for a session token. Creates the account on first login.
 * The admin panel sends `admin: true` and gets an admin session (or the authenticator step) instead.
 */
auth.post('/verify', async (c) => {
  const { email: raw, code, admin: forAdmin } = await c.req.json<{ email?: string; code?: string; admin?: boolean }>();
  const email = (raw ?? '').trim().toLowerCase();
  const emailKey = `wrong:email:${await sha256(email)}`;
  const net = await clientKey(c);
  if (net && (await hits(c.env, emailKey)) >= WRONG_PER_EMAIL) fail(429, 'Too many wrong codes. Please try again in an hour.', 'rate_limited');
  if (net && (await hits(c.env, `wrong:net:${net}`)) >= WRONG_PER_NETWORK) fail(429, 'Too many wrong codes from your network. Please try again in an hour.', 'rate_limited');

  const row = await c.env.DB.prepare('SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?')
    .bind(email)
    .first<{ code_hash: string; expires_at: number; attempts: number }>();
  if (!row || row.expires_at < now()) fail(400, 'That code has expired. Ask for a new one.');
  if (row!.attempts >= 5) fail(429, 'Too many wrong codes. Ask for a new one.');
  if (!safeEqual(row!.code_hash, await sha256(email + ':' + (code ?? '').trim()))) {
    await c.env.DB.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run();
    if (net) await Promise.all([hit(c.env, emailKey, WRONG_PER_EMAIL), hit(c.env, `wrong:net:${net}`, WRONG_PER_NETWORK)]);
    fail(400, 'That code doesn’t match.');
  }
  await c.env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run();

  const devMode = c.env.DEV_LOGIN_CODES === 'true';
  const wantsAdmin = c.env.ADMIN_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(email);
  let user = await c.env.DB.prepare('SELECT id, email, role, name FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; email: string; role: 'customer' | 'admin'; name: string }>();
  const isNew = !user;
  if (!user) {
    const id = newId('u');
    await c.env.DB.prepare('INSERT INTO users (id, email, role) VALUES (?, ?, ?)').bind(id, email, wantsAdmin && !devMode ? 'admin' : 'customer').run();
    user = { id, email, role: wantsAdmin && !devMode ? 'admin' : 'customer', name: '' };
  } else if (wantsAdmin && !devMode && user.role !== 'admin') {
    await c.env.DB.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(user.id).run();
    user.role = 'admin';
  }
  // Never hand out admin sessions while codes are visible in API responses.
  const role = devMode ? 'customer' : user.role;

  if (forAdmin) {
    if (devMode) fail(403, 'Admin login needs real email login (test mode is on).');
    if (role !== 'admin') fail(403, 'This account isn’t an admin. Admin emails are set with the ADMIN_EMAILS variable.');
    return c.json(await adminLoginStep(c.env, { id: user.id, email, role }));
  }
  const token = await signSession({ id: user.id, email, role }, c.env.JWT_SECRET);
  return c.json({ token, isNew, user: { id: user.id, email, name: user.name, role } });
});

/** Admin panel, step 3: the authenticator code (or a recovery code) for the ticket from /verify. */
auth.post('/totp', async (c) => {
  const { ticket, code } = await c.req.json<{ ticket?: string; code?: string }>();
  const t = ticket ? await verifySession(ticket, c.env.JWT_SECRET) : null;
  if (!t || t.scope !== 'totp') fail(401, 'This login took too long. Please start again.');
  const key = `wrong:2fa:${t!.id}`;
  if ((await hits(c.env, key)) >= WRONG_2FA) fail(429, 'Too many wrong codes. Please try again in an hour.', 'rate_limited');
  const user = await c.env.DB.prepare('SELECT id, email, role, suspended FROM users WHERE id = ?').bind(t!.id)
    .first<{ id: string; email: string; role: 'customer' | 'admin'; suspended: number }>();
  if (!user || user.role !== 'admin' || user.suspended) fail(403, 'This account isn’t an admin.');
  const how = await checkSecondFactor(c.env, user!.id, code ?? '');
  if (!how) {
    await hit(c.env, key, WRONG_2FA);
    fail(400, 'That code doesn’t match. Use the newest code from your authenticator app, or a recovery code.');
  }
  const left = how === 'recovery'
    ? (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM admin_recovery_codes WHERE user_id = ? AND used_at IS NULL').bind(user!.id).first<{ n: number }>())?.n ?? 0
    : undefined;
  const u = { id: user!.id, email: user!.email, role: user!.role };
  return c.json({ token: await adminToken(c.env, u, true), user: u, ...(left !== undefined ? { recoveryLeft: left } : {}) });
});
