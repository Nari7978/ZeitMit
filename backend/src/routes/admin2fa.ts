import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { adminToken, newRecoveryCodes, recoveryHash, twoStepRequired } from '../lib/admin2fa';
import { open, seal } from '../lib/crypto';
import { matchTotp, newTotpSecret, otpauthUri } from '../lib/totp';
import { fail, now } from '../lib/util';

/** Setting up two-step login for the admin panel (mounted under /admin/2fa, behind requireAdmin). */
export const admin2fa = new Hono<AppEnv>();

admin2fa.get('/', async (c) => {
  const u = c.get('user');
  const r = await c.env.DB.prepare('SELECT enabled_at FROM admin_2fa WHERE user_id = ?').bind(u.id).first<{ enabled_at: number | null }>();
  const left = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM admin_recovery_codes WHERE user_id = ? AND used_at IS NULL').bind(u.id).first<{ n: number }>();
  return c.json({ required: twoStepRequired(c.env), enabled: !!r?.enabled_at, enabledAt: r?.enabled_at ?? null, recoveryLeft: left?.n ?? 0 });
});

/** Step 1: a new secret for the authenticator app. Once two-step login is on, changing it needs a full session. */
admin2fa.post('/setup', async (c) => {
  const u = c.get('user');
  const r = await c.env.DB.prepare('SELECT enabled_at FROM admin_2fa WHERE user_id = ?').bind(u.id).first<{ enabled_at: number | null }>();
  if (r?.enabled_at && !u.mfa) fail(403, 'Two-step login is already on. Log in with your authenticator code to change it.');
  const secret = newTotpSecret();
  await c.env.DB.prepare(
    'INSERT INTO admin_2fa (user_id, secret, enabled_at, last_step) VALUES (?, ?, NULL, 0) ON CONFLICT (user_id) DO UPDATE SET secret = excluded.secret, enabled_at = NULL, last_step = 0',
  ).bind(u.id, await seal(c.env, secret)).run();
  return c.json({ secret, uri: otpauthUri(secret, u.email) });
});

/** Step 2: the first code from the app turns it on; returns one-time recovery codes and a full session. */
admin2fa.post('/enable', async (c) => {
  const u = c.get('user');
  const { code } = await c.req.json<{ code?: string }>();
  const r = await c.env.DB.prepare('SELECT secret, enabled_at FROM admin_2fa WHERE user_id = ?').bind(u.id).first<{ secret: string; enabled_at: number | null }>();
  if (!r) fail(400, 'Start the setup first.');
  if (r!.enabled_at) fail(409, 'Two-step login is already on.');
  const step = await matchTotp(await open(c.env, r!.secret), code ?? '', now());
  if (step === null) fail(400, 'That code doesn’t match. Check the time on your phone and try the newest code.');
  const codes = newRecoveryCodes();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE admin_2fa SET enabled_at = ?, last_step = ? WHERE user_id = ?').bind(now(), step, u.id),
    c.env.DB.prepare('DELETE FROM admin_recovery_codes WHERE user_id = ?').bind(u.id),
    ...(await Promise.all(codes.map(async (rc) =>
      c.env.DB.prepare('INSERT INTO admin_recovery_codes (user_id, code_hash) VALUES (?, ?)').bind(u.id, await recoveryHash(u.id, rc))))),
  ]);
  return c.json({ ok: true, recoveryCodes: codes, token: await adminToken(c.env, u, true) });
});

/** New recovery codes (the old ones stop working). Needs a session that passed the authenticator step. */
admin2fa.post('/recovery-codes', async (c) => {
  const u = c.get('user');
  if (!u.mfa) fail(403, 'Log in with your authenticator code first.');
  const codes = newRecoveryCodes();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM admin_recovery_codes WHERE user_id = ?').bind(u.id),
    ...(await Promise.all(codes.map(async (rc) =>
      c.env.DB.prepare('INSERT INTO admin_recovery_codes (user_id, code_hash) VALUES (?, ?)').bind(u.id, await recoveryHash(u.id, rc))))),
  ]);
  return c.json({ recoveryCodes: codes });
});
