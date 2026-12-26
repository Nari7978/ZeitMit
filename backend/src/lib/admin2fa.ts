import type { AuthUser, Env } from '../types';
import { ADMIN_SESSION_SECONDS, signSession } from './auth';
import { open } from './crypto';
import { matchTotp } from './totp';
import { now, sha256 } from './util';

/** Two-step login for the admin panel: after the email code, a code from an authenticator app (or a recovery code). */
export const twoStepRequired = (env: Env) => env.ADMIN_2FA !== 'off';

type Row = { secret: string; enabled_at: number | null; last_step: number };
const row = (env: Env, userId: string) =>
  env.DB.prepare('SELECT secret, enabled_at, last_step FROM admin_2fa WHERE user_id = ?').bind(userId).first<Row>();

export async function twoStepEnabled(env: Env, userId: string) {
  return !!(await row(env, userId))?.enabled_at;
}

/** An admin-panel session (12 hours). `mfa`: passed the authenticator step (or two-step login is off). */
export const adminToken = (env: Env, user: AuthUser, mfa: boolean) =>
  signSession(user, env.JWT_SECRET, { scope: 'admin', mfa: mfa || !twoStepRequired(env), ttl: ADMIN_SESSION_SECONDS });

/**
 * What the admin panel gets after a correct email code:
 * - two-step login on: a 5-minute ticket for the authenticator step (needTotp);
 * - not set up yet: a session that can only set it up (setup2fa);
 * - two-step login off (local development): a full session.
 */
export async function adminLoginStep(env: Env, user: AuthUser) {
  const pub = { id: user.id, email: user.email, role: user.role };
  if (!twoStepRequired(env)) return { token: await adminToken(env, user, true), user: pub };
  if (await twoStepEnabled(env, user.id)) {
    return { needTotp: true, ticket: await signSession(user, env.JWT_SECRET, { scope: 'totp', ttl: 300 }), user: pub };
  }
  return { token: await adminToken(env, user, false), setup2fa: true, user: pub };
}

/** Checks an authenticator code (each 30-second code works once) or an unused recovery code (used up by this). */
export async function checkSecondFactor(env: Env, userId: string, code: string): Promise<'totp' | 'recovery' | null> {
  const r = await row(env, userId);
  if (!r?.enabled_at) return null;
  const clean = code.trim();
  if (/^\d{6}$/.test(clean.replace(/\s/g, ''))) {
    const step = await matchTotp(await open(env, r.secret), clean, now(), r.last_step);
    if (step === null) return null;
    // Only one request can claim this step (guards against two logins racing with the same code).
    const won = await env.DB.prepare('UPDATE admin_2fa SET last_step = ? WHERE user_id = ? AND last_step < ?').bind(step, userId, step).run();
    return won.meta.changes ? 'totp' : null;
  }
  const hash = await recoveryHash(userId, clean);
  const used = await env.DB.prepare('UPDATE admin_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
    .bind(now(), userId, hash).run();
  return used.meta.changes ? 'recovery' : null;
}

/** Recovery codes: 10 letters/digits, shown once as XXXXX-XXXXX, stored hashed. */
const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRecoveryCodes(n = 8) {
  return Array.from({ length: n }, () => {
    const b = crypto.getRandomValues(new Uint8Array(10));
    const s = Array.from(b, (x) => RC_ALPHABET[x % RC_ALPHABET.length]).join('');
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
export const recoveryHash = (userId: string, code: string) => sha256(`${userId}:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
