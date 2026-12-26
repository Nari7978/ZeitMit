// Payouts through Stripe Connect, simulated (no Stripe key locally): onboarding link, status, a payout sent as a
// transfer from the admin panel, and bank payouts still working. Needs STRIPE_CONNECT=on (wrangler dev --var).
// Usage: node scripts/connect.mjs [baseUrl]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const run = Date.now().toString(36);
const who = (p) => `connect-${p}-${run}@example.com`;
const call = async (method, path, token, body) => {
  const res = await fetch(BASE + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return { status: res.status, data: await res.json().catch(() => null), text: res.headers.get('content-type')?.includes('html') ? await res.text().catch(() => '') : '' };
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

const comp = await login(who('comp'));
let r = await call('GET', '/companion/payouts', comp.token);
ok(r.status === 200 && r.data?.connect?.started === false && r.data?.connect?.ready === false && r.data?.connect?.required === false,
  `payouts offer Stripe when it's switched on (${JSON.stringify(r.data?.connect)})`);
r = await call('POST', '/companion/payouts/stripe', comp.token);
ok(r.status === 200 && /\/payouts\/stripe-return/.test(r.data?.url ?? ''), 'setting up gives the Stripe onboarding link (simulated: straight back)');
const acct = one(`SELECT account_id, ready FROM connect_accounts WHERE user_id = '${comp.user.id}'`);
ok(acct?.account_id?.startsWith('acct_'), `their Stripe account is remembered (${acct?.account_id})`);
r = await call('GET', '/companion/payouts/stripe', comp.token);
ok(r.data?.started === true && r.data?.ready === true, 'once onboarded, payouts through Stripe are ready');
r = await call('POST', '/companion/payouts/stripe', comp.token);
ok(r.status === 200 && one(`SELECT COUNT(*) AS n FROM connect_accounts WHERE user_id = '${comp.user.id}'`).n === 1, 'asking again reuses the same account');
r = await fetch(`${BASE}/payouts/stripe-return`).then(async (x) => ({ status: x.status, text: await x.text() }));
ok(r.status === 200 && r.text.includes('zeitmit://payouts'), 'the return page hands over to the app');

// A requested Stripe payout: the admin approves it and the transfer goes out (simulated), once.
const boss = await login(who('boss'));
sql(`UPDATE users SET role = 'admin' WHERE id = '${boss.user.id}'`);
const A = forge({ sub: boss.user.id, email: who('boss'), role: 'admin', scope: 'admin', mfa: true });
const pid = `po_test_${run}`;
sql(`INSERT INTO payouts (id, companion_id, amount, holder_name, iban, method) VALUES ('${pid}', '${comp.user.id}', 2500, '', '', 'stripe')`);
r = await call('GET', '/admin/payouts', A);
const row = (r.data ?? []).find((x) => x.id === pid);
ok(row?.method === 'stripe' && row?.iban === '', 'the admin panel shows it as a Stripe payout');
r = await call('POST', `/admin/payouts/${pid}/paid`, A, {});
ok(r.status === 200 && r.data?.transferId === `tr_test_${pid}`, `approving it sends the transfer (${r.data?.transferId})`);
const after = one(`SELECT status, transfer_id, reference FROM payouts WHERE id = '${pid}'`);
ok(after.status === 'paid' && after.transfer_id === `tr_test_${pid}` && after.reference === `tr_test_${pid}`, 'it is marked paid with the transfer reference');
r = await call('POST', `/admin/payouts/${pid}/paid`, A, {});
ok(r.status === 409, 'pressing again sends nothing more');

// Someone without a Stripe account still gets bank payouts (STRIPE_CONNECT=on, not "only").
const other = await login(who('bank'));
r = await call('GET', '/companion/payouts', other.token);
ok(r.data?.connect?.started === false, 'others keep the bank account option');
r = await call('POST', '/companion/payouts', other.token);
ok(r.status === 400 && /bank account/i.test(r.data?.error ?? ''), 'and need a bank account (or Stripe) to request a payout');

console.log(failures ? `\n${failures} connect check(s) failed` : '\nAll connect checks passed');
process.exit(failures ? 1 : 0);
