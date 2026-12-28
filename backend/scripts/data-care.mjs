// Data care checks against the local API: account deletion requests (ticket, due date, logout, erase with a record),
// app error reports, invoice copies, encrypted bank details, and the hourly clean-ups (retention periods).
// Needs DEV_LOGIN_CODES = "true" and DATA_KEY (local .dev.vars). Usage: node scripts/data-care.mjs [baseUrl]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const run = Date.now().toString(36);
const who = (p) => `care-${p}-${run}@example.com`;

const call = async (method, path, token, body, headers = {}) => {
  const res = await fetch(BASE + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const one = (q) => all(q)[0];
const login = async (email) => {
  const r = await call('POST', '/auth/request-code', null, { email });
  return (await call('POST', '/auth/verify', null, { email, code: r.data.devCode })).data;
};
const forge = (claims) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 1800, ...claims })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const hourly = async () => {
  await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${Math.floor(Date.now() / 3600000) * 3600000}`);
  await new Promise((r) => setTimeout(r, 2000));
};

// Rate limit counters from earlier runs this hour would skew the limit checks: start clean (local test database only).
sql('DELETE FROM rate_limits');

const boss = await login(who('boss'));
sql(`UPDATE users SET role = 'admin' WHERE id = '${boss.user.id}'`);
const A = forge({ sub: boss.user.id, email: who('boss'), role: 'admin', scope: 'admin', mfa: true });

// ── Account deletion requests ────────────────────────────────────────────────
const leaver = await login(who('leaver'));
await call('PATCH', '/me', leaver.token, { name: 'Lea Leaving', ageConfirmed: true });
let r = await call('DELETE', '/me', leaver.token);
ok(r.status === 200, `deleting the account in the app works (${r.status})`);
r = await call('GET', '/me', leaver.token);
ok(r.status === 401 && r.data?.code === 'deleted', `afterwards the app is logged out, not shown as suspended (${r.status} ${r.data?.code})`);
const tk = one(`SELECT id, category, priority, subject, status FROM tickets WHERE source = 'deletion' AND requester_id = '${leaver.user.id}'`);
ok(tk && tk.category === 'account' && tk.priority === 'high' && /erase by/.test(tk.subject), `the team gets a ticket with the due date (“${tk?.subject}”)`);
r = await call('GET', '/admin/deletion-requests', A);
const req = (r.data ?? []).find((x) => x.id === leaver.user.id);
ok(!!req && req.dueAt - req.requestedAt === 30 * 86400, 'the admin panel lists the request, due in 30 days');
r = await call('GET', '/admin/stats', A);
ok(r.data?.pendingDeletions >= 1, `the overview counts deletions to carry out (${r.data?.pendingDeletions})`);

// Escalation: a request 24 days old turns its ticket urgent.
sql(`UPDATE users SET delete_requested_at = unixepoch() - 24 * 86400 WHERE id = '${leaver.user.id}'`);
await hourly();
ok(one(`SELECT priority FROM tickets WHERE id = '${tk.id}'`)?.priority === 'urgent', 'a week before the month is up, the ticket turns urgent');

r = await call('DELETE', `/admin/users/${leaver.user.id}?confirm=1`, A);
ok(r.status === 200, `the admin carries it out (${r.status})`);
ok(!one(`SELECT id FROM users WHERE id = '${leaver.user.id}'`), 'the account is gone');
const rec = one(`SELECT requester_id, requester_email, subject, status FROM tickets WHERE id = '${tk.id}'`);
ok(rec && rec.requester_id === null && rec.requester_email === null && rec.status === 'resolved' && rec.subject === 'Account deleted on request',
  'an anonymous record says it was done (GDPR accountability)');

// ── App error reports ────────────────────────────────────────────────────────
const cust = await login(who('cust'));
r = await call('POST', '/client-errors', null, { message: `TypeError: boom ${run}`, stack: 'at Screen (Discover.tsx:1)', screen: '/', fatal: false, appVersion: '1.3.18', platform: 'android 35' });
ok(r.status === 201, `the app can report an error before login (${r.status})`);
r = await call('POST', '/client-errors', cust.token, { message: `TypeError: boom ${run}`, screen: '/search', fatal: true, appVersion: '1.3.18', platform: 'android 35' });
ok(r.status === 201, 'and after login');
r = await call('POST', '/client-errors', null, { message: '' });
ok(r.status === 400, 'an empty report is refused');
r = await call('GET', '/admin/client-errors', A);
const er = (r.data ?? []).find((x) => x.message === `TypeError: boom ${run}`);
ok(er && er.count === 2 && er.fatal === 1 && er.people === 1, `the admin panel shows it once, 2 times, 1 closed the app (${er?.count}, ${er?.fatal})`);
r = await call('GET', '/admin/client-errors', cust.token);
ok(r.status === 403, 'only admins see error reports');
for (let i = 0; i < 31; i++) await call('POST', '/client-errors', null, { message: `flood ${run}` }, { 'CF-Connecting-IP': '198.51.100.7' });
ok(one(`SELECT COUNT(*) AS n FROM client_errors WHERE message = 'flood ${run}'`)?.n === 30, 'a crash loop is capped at 30 reports an hour');

// ── Encrypted bank details ───────────────────────────────────────────────────
r = await call('PUT', '/companion/payouts/account', cust.token, { holderName: 'Cora Customer', iban: 'DE89370400440532013000' });
ok(r.status === 201 && r.data?.ibanMasked === 'DE89 •••• 3000', `a bank account is saved (${r.status} ${r.data?.ibanMasked})`);
const stored = one(`SELECT iban FROM payout_accounts WHERE user_id = '${cust.user.id}'`)?.iban ?? '';
ok(stored.startsWith('enc:v1:') && !stored.includes('0532013000'), 'the IBAN is stored encrypted');
r = await call('GET', '/companion/payouts', cust.token);
ok(r.data?.account?.ibanMasked === 'DE89 •••• 3000', 'and shown masked as before');
sql(`UPDATE payout_accounts SET iban = 'DE89370400440532013000' WHERE user_id = '${cust.user.id}'`);
await hourly();
const again = one(`SELECT iban FROM payout_accounts WHERE user_id = '${cust.user.id}'`)?.iban ?? '';
ok(again.startsWith('enc:v1:'), 'bank details saved before encryption get encrypted by the hourly job');
// A companion's person page in the admin panel decrypts it for the masked view.
const jonas = one("SELECT id, email FROM users WHERE id = 'demo_jonas'");
if (jonas) {
  const J = forge({ sub: jonas.id, email: jonas.email, role: 'customer' });
  await call('PUT', '/companion/payouts/account', J, { holderName: 'Jonas Demo', iban: 'DE02120300000000202051' });
  r = await call('GET', `/admin/users/${jonas.id}`, A);
  ok(r.data?.companion?.payoutAccount === 'DE02 •••• 2051', `the person page still shows it masked (${r.data?.companion?.payoutAccount})`);
}

// ── Invoice copies ───────────────────────────────────────────────────────────
const inv = one("SELECT number, snapshot FROM invoices WHERE snapshot IS NOT NULL ORDER BY seq DESC LIMIT 1");
if (inv) {
  const snap = JSON.parse(inv.snapshot);
  ok(snap.subject.includes(inv.number) && snap.text.length > 100, `invoices keep a copy of what was sent (${inv.number})`);
} else {
  // No invoice in this database yet (fresh run): make one with a gift card (test mode pays at once).
  const g = await call('POST', '/gifts', cust.token, { amount: 50, to: 'A friend' });
  await new Promise((res) => setTimeout(res, 1500));
  const row = one(`SELECT number, snapshot FROM invoices WHERE ref_id = '${g.data?.id}'`);
  ok(!!row?.snapshot && JSON.parse(row.snapshot).subject.includes(row.number), 'invoices keep a copy of what was sent');
}

// ── Gift cards: valid until the end of the third year ────────────────────────
r = await call('POST', '/gifts', cust.token, { amount: 50, to: 'Another friend' });
const exp = one(`SELECT expires_at FROM gifts WHERE id = '${r.data?.id}'`)?.expires_at;
const end = new Date(exp * 1000);
ok(end.getUTCFullYear() === new Date().getUTCFullYear() + 3 && end.getUTCMonth() === 11 && end.getUTCDate() === 31, `a gift card is valid until the end of ${end.getUTCFullYear()}`);

// ── The gender filter in Discover stays on the phone: the server never keeps it ──
{
  const u = await login(who('showme'));
  const r = await call('PATCH', '/me', u.token, { prefs: { discoveryPref: 'w', discoveryMaxRate: 35 } });
  const stored = JSON.parse(one(`SELECT prefs FROM users WHERE id = '${u.user.id}'`)?.prefs ?? '{}');
  ok(r.status === 200 && stored.discoveryMaxRate === 35 && !('discoveryPref' in stored), 'the price limit is saved, the gender filter is not');
  const me = (await call('GET', '/me', u.token)).data;
  ok(me?.prefs?.discoveryPref === 'any' && me.prefs.discoveryMaxRate === 35, 'older apps read "any" for the gender filter');
}

// ── Retention: old notifications and messages go, recent ones stay ───────────
sql(`INSERT INTO notifications (id, user_id, icon, tone, title, body, created_at) VALUES ('n_old_${run}', '${cust.user.id}', 'bell', 'violet', 'Old', 'Old', unixepoch() - 91 * 86400), ('n_new_${run}', '${cust.user.id}', 'bell', 'violet', 'New', 'New', unixepoch() - 89 * 86400)`);
sql(`INSERT INTO client_errors (id, message, created_at) VALUES ('ce_old_${run}', 'old ${run}', unixepoch() - 31 * 86400)`);
await hourly();
ok(!one(`SELECT id FROM notifications WHERE id = 'n_old_${run}'`), 'notifications older than 90 days are deleted');
ok(!!one(`SELECT id FROM notifications WHERE id = 'n_new_${run}'`), 'newer ones stay');
ok(!one(`SELECT id FROM client_errors WHERE id = 'ce_old_${run}'`), 'error reports older than 30 days are deleted');
ok(all("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('reports_target', 'blocks_blocked')").length === 2, 'reports and blocks have their indexes');

console.log(failures ? `\n${failures} data care check(s) failed` : '\nAll data care checks passed');
process.exit(failures ? 1 : 0);
