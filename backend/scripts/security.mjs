// Security checks against the local API: login limits, tokens kept out of URLs, live-connection tickets, admin-panel
// sessions with two-step login (authenticator codes, recovery codes), CORS and private photos.
// Needs DEV_LOGIN_CODES = "true" (local .dev.vars). Usage: node scripts/security.mjs [baseUrl]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const run = Date.now().toString(36);
const who = (p) => `sec-${p}-${run}@example.com`;

const call = async (method, path, token, body, headers = {}) => {
  const res = await fetch(BASE + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
};
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const login = async (email) => {
  const r = await call('POST', '/auth/request-code', null, { email });
  return (await call('POST', '/auth/verify', null, { email, code: r.data.devCode })).data;
};
const forge = (claims) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 1800, ...claims })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};

// Authenticator codes, as an app computes them (RFC 6238).
const base32 = (s) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const out = [];
  for (const ch of s.replace(/[^A-Z2-7]/g, '')) { value = (value << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
};
const stepNow = () => Math.floor(Date.now() / 1000 / 30);
/** The code for an absolute 30-second step (tests pin the step so a boundary mid-test can't change the code). */
const totp = (secret, step = stepNow()) => {
  const msg = Buffer.alloc(8); msg.writeUInt32BE(Math.floor(step / 2 ** 32), 0); msg.writeUInt32BE(step % 2 ** 32, 4);
  const h = crypto.createHmac('sha1', base32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
};

// Rate limit counters from earlier runs this hour would skew the limit checks: start clean (local test database only).
sql('DELETE FROM rate_limits');

// ── Tokens stay out of URLs ──────────────────────────────────────────────────
const cust = await login(who('cust'));
ok(!!cust?.token, 'customer logs in (test mode)');
let r = await call('GET', `/me?token=${encodeURIComponent(cust.token)}`, null);
ok(r.status === 401, `a session token in the URL is refused on normal routes (${r.status})`);
r = await call('GET', '/me', cust.token);
ok(r.status === 200, 'the same token in the Authorization header works');

r = await call('POST', '/me/ws-ticket', cust.token);
ok(typeof r.data?.ticket === 'string', 'the app gets a live-connection ticket');
const ticket = r.data.ticket;
r = await call('GET', '/me', ticket);
ok(r.status === 401, `a live-connection ticket can't be used as a session (${r.status})`);
const wsOpens = (url) => new Promise((resolve) => {
  const ws = new WebSocket(url);
  const t = setTimeout(() => { try { ws.close(); } catch {} resolve(false); }, 5000);
  ws.onopen = () => { clearTimeout(t); ws.close(); resolve(true); };
  ws.onerror = () => { clearTimeout(t); resolve(false); };
});
const WS = BASE.replace(/^http/, 'ws');
ok(await wsOpens(`${WS}/live?token=${encodeURIComponent(ticket)}`), 'the ticket opens a live connection');
ok(await wsOpens(`${WS}/live?token=${encodeURIComponent(cust.token)}`), 'older apps: a session token still opens a live connection');
ok(!(await wsOpens(`${WS}/live?token=garbage`)), 'a bad token opens nothing');

r = await call('GET', '/me', forge({ sub: cust.user.id, email: who('cust'), role: 'customer', scope: 'totp' }));
ok(r.status === 401, `a pending authenticator-step ticket isn't a session (${r.status})`);

// ── Private photos: header only ──────────────────────────────────────────────
const tinyJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
r = await call('POST', '/photos', cust.token, { kind: 'id', data: tinyJpeg });
const idUrl = r.data?.url;
ok(r.status === 201 && !!idUrl, `an ID photo uploads (${r.status})`);
if (idUrl) {
  let p = await fetch(`${BASE}${idUrl}?token=${encodeURIComponent(cust.token)}`);
  ok(p.status === 403, `a private photo with the token in the URL is refused (${p.status})`);
  p = await fetch(`${BASE}${idUrl}`, { headers: { Authorization: `Bearer ${cust.token}` } });
  ok(p.status === 200, `its owner gets it with the header (${p.status})`);
}

// ── Admin sessions: admin-panel scope, role from the database ────────────────
const boss = await login(who('boss'));
sql(`UPDATE users SET role = 'admin' WHERE id = '${boss.user.id}'`);
const base = { sub: boss.user.id, email: who('boss'), role: 'admin' };
r = await call('GET', '/admin/stats', forge(base));
ok(r.status === 403 && r.data?.code === 'admin_login', `an app session (no admin-panel scope) can't open admin routes (${r.status} ${r.data?.code})`);
r = await call('GET', '/admin/stats', forge({ ...base, scope: 'admin', mfa: true }));
ok(r.status === 200, `an admin-panel session that passed two-step login works (${r.status})`);
r = await call('GET', '/admin/stats', forge({ ...base, scope: 'admin' }));
ok(r.status === 403 && r.data?.code === '2fa_required', `without two-step login, admin routes ask for it (${r.data?.code})`);
r = await call('GET', '/admin/2fa', forge({ ...base, scope: 'admin' }));
ok(r.status === 200 && r.data?.enabled === false && r.data?.required === true, 'but its setup is open');
r = await call('GET', '/admin/stats', forge({ sub: cust.user.id, email: who('cust'), role: 'admin', scope: 'admin', mfa: true }));
ok(r.status === 403, `a customer claiming "admin" in a token is refused: the role comes from the database (${r.status})`);
r = await call('POST', '/auth/verify', null, { email: who('boss'), code: '000000', admin: true });
ok(r.status === 400 || r.status === 403, 'admin-panel login in test mode is refused');

// ── Two-step login: setup, authenticator codes, replay, recovery codes ───────
const setupOnly = forge({ ...base, scope: 'admin' });
r = await call('POST', '/admin/2fa/setup', setupOnly);
const secret = r.data?.secret;
ok(r.status === 200 && /^[A-Z2-7]{32}$/.test(secret ?? '') && r.data?.uri?.startsWith('otpauth://totp/'), 'setup gives a secret and an authenticator link');
const s0 = stepNow();
r = await call('POST', '/admin/2fa/enable', setupOnly, { code: '123456' === totp(secret, s0) ? '654321' : '123456' });
ok(r.status === 400, 'a wrong first code doesn’t turn it on');
r = await call('POST', '/admin/2fa/enable', setupOnly, { code: totp(secret, s0) });
ok(r.status === 200 && r.data?.recoveryCodes?.length === 8 && typeof r.data?.token === 'string', 'the right code turns it on, with 8 recovery codes and a full session');
const recovery = r.data?.recoveryCodes ?? [];
r = await call('GET', '/admin/stats', r.data?.token);
ok(r.status === 200, 'that session opens admin routes');
r = await call('POST', '/admin/2fa/setup', setupOnly);
ok(r.status === 403, 'once on, a session without the authenticator step can’t replace the secret');

const step = forge({ ...base, scope: 'totp', exp: Math.floor(Date.now() / 1000) + 300 });
r = await call('POST', '/auth/totp', null, { ticket: step, code: totp(secret, s0) });
ok(r.status === 400, 'the code already used to turn it on can’t be used again');
r = await call('POST', '/auth/totp', null, { ticket: step, code: totp(secret, s0 + 1) });
ok(r.status === 200 && typeof r.data?.token === 'string', 'a fresh authenticator code logs in');
const full = r.data?.token;
r = await call('POST', '/auth/totp', null, { ticket: step, code: totp(secret, s0 + 1) });
ok(r.status === 400, 'and that code works only once');
r = await call('GET', '/admin/stats', full);
ok(r.status === 200, 'the admin-panel session works');
r = await call('POST', '/auth/totp', null, { ticket: step, code: recovery[0] });
ok(r.status === 200 && r.data?.recoveryLeft === 7, `a recovery code logs in once (${r.data?.recoveryLeft} left)`);
r = await call('POST', '/auth/totp', null, { ticket: step, code: recovery[0] });
ok(r.status === 400, 'and is used up');
r = await call('POST', '/auth/totp', null, { ticket: forge({ ...base, scope: 'totp', exp: Math.floor(Date.now() / 1000) - 5 }), code: totp(secret, s0 + 1) });
ok(r.status === 401, 'an expired authenticator step needs a new login');
r = await call('POST', '/admin/2fa/recovery-codes', full);
ok(r.status === 200 && r.data?.recoveryCodes?.length === 8, 'new recovery codes can be made');
r = await call('POST', '/auth/totp', null, { ticket: step, code: recovery[1] });
ok(r.status === 400, 'and the old ones stop working');
for (let i = 0; i < 10; i++) await call('POST', '/auth/totp', null, { ticket: step, code: 'AAAAA-AAAAA' });
r = await call('POST', '/auth/totp', null, { ticket: step, code: totp(secret, s0 + 1) });
ok(r.status === 429, `after 10 wrong codes the authenticator step pauses for an hour (${r.status})`);

// Demoted: the database says customer now, so the admin-panel session stops working at once.
sql(`UPDATE users SET role = 'customer' WHERE id = '${boss.user.id}'`);
r = await call('GET', '/admin/stats', full);
ok(r.status === 403, `taking admin rights away works at once (${r.status})`);

// ── Login limits (with a network address, as behind Cloudflare) ──────────────
const net = (n) => ({ 'CF-Connecting-IP': `203.0.113.${n}` });
const skipWait = (email) => sql(`UPDATE login_codes SET expires_at = expires_at - 40 WHERE email = '${email}'`);
const e1 = who('limit');
let last;
for (let i = 0; i < 7; i++) { last = await call('POST', '/auth/request-code', null, { email: e1 }, net(9)); skipWait(e1); }
ok(last.status === 429 && last.data?.code === 'rate_limited', `the 7th code for one address in an hour is refused (${last.status})`);
for (let i = 0; i < 21; i++) last = await call('POST', '/auth/request-code', null, { email: who(`net${i}`) }, net(10));
ok(last.status === 429 && last.data?.code === 'rate_limited', `the 21st code from one network in an hour is refused (${last.status})`);

const e2 = who('guess');
r = await call('POST', '/auth/request-code', null, { email: e2 }, net(11));
for (let i = 0; i < 5; i++) await call('POST', '/auth/verify', null, { email: e2, code: '000000' }, net(11));
r = await call('POST', '/auth/verify', null, { email: e2, code: r.data.devCode }, net(11));
ok(r.status === 429, 'after 5 wrong tries a code is dead');
skipWait(e2);
r = await call('POST', '/auth/request-code', null, { email: e2 }, net(11));
const fresh = r.data?.devCode;
for (let i = 0; i < 5; i++) await call('POST', '/auth/verify', null, { email: e2, code: '000000' }, net(11));
skipWait(e2);
await call('POST', '/auth/request-code', null, { email: e2 }, net(12));
r = await call('POST', '/auth/verify', null, { email: e2, code: fresh }, net(12));
ok(r.status === 429 && r.data?.code === 'rate_limited', `after 10 wrong codes in an hour, new codes don't reset the count (${r.status})`);

// ── CORS: only ZeitMit's own sites ───────────────────────────────────────────
const pre = (origin) => fetch(`${BASE}/me`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
let h = await pre('https://zeitmit-admin.pages.dev');
ok(h.headers.get('access-control-allow-origin') === 'https://zeitmit-admin.pages.dev', 'the admin panel may call the API from a browser');
h = await pre('https://zeitmit.pages.dev');
ok(h.headers.get('access-control-allow-origin') === 'https://zeitmit.pages.dev', 'the website may too');
h = await pre('https://evil.example');
ok(!h.headers.get('access-control-allow-origin'), 'other websites may not');

console.log(failures ? `\n${failures} security check(s) failed` : '\nAll security checks passed');
process.exit(failures ? 1 : 0);
