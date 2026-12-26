// The reminder before an in-person meet-up (the customer to show the meet code, the companion to ask for it), and
// pushes in each person's language (with German amounts as "30,80 €"). Runs against a LOCAL API that sends pushes to
// this script, with the demo companions seeded, e.g.
//   npx wrangler dev --local --test-scheduled --var EXPO_PUSH_URL:http://localhost:8798/push
// Usage: node scripts/reminders.mjs [api]
import { execSync } from 'node:child_process';
import http from 'node:http';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const CID = 'demo_jonas'; // in person only
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures++; };

// Mock Expo push service: keeps every push
const pushes = [];
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; }).on('end', () => {
    try { const m = JSON.parse(body); for (const p of Array.isArray(m) ? m : [m]) pushes.push({ ...p, at: Date.now() }); } catch { /* not JSON */ }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":[]}');
  });
});
await new Promise((r) => mock.listen(8798, r));

const call = async (method, path, token, body) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const login = async (email) => {
  const r = await call('POST', '/auth/request-code', null, { email });
  return (await call('POST', '/auth/verify', null, { email, code: r.data.devCode })).data;
};
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const cron = async () => { await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*`); await new Promise((r) => setTimeout(r, 1200)); };
const notes = async (token) => (await call('GET', '/me/notifications', token)).data ?? [];
const nextFree = async (cid, kind, after = 0) => {
  const av = (await call('GET', `/companions/${cid}/availability`)).data;
  const k = av.kinds[kind];
  for (const [s, e] of k.open) {
    const start = Math.ceil(Math.max(s, k.earliest + after) / 900) * 900;
    if (e - start >= 3600) return start;
  }
  return null;
};

const stamp = Date.now();
const J = await login('jonas@demo.zeitmit.app');
const open = (await call('GET', '/companion/bookings', J.token)).data;
for (const x of [...(open?.requests ?? []), ...(open?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, J.token, { reason: 'Something else' });
await call('PATCH', '/me', J.token, { language: 'en', pushToken: `ExponentPushToken[jonas-${stamp}]` });
const M = await login(`remind+${stamp}@example.com`);
// A first name of its own each run, so reminders left from an earlier run don't count
const first = `Max${String(stamp).slice(-5)}`;
await call('PATCH', '/me', M.token, { name: `${first} Muster`, ageConfirmed: true, language: 'de', pushToken: `ExponentPushToken[max-${stamp}]` });
sql(`UPDATE users SET id_status = 'approved' WHERE id = '${M.user.id}'`);
const toMax = (since) => pushes.filter((p) => p.to === `ExponentPushToken[max-${stamp}]` && p.at >= since);
const toJonas = (since) => pushes.filter((p) => p.to === `ExponentPushToken[jonas-${stamp}]` && p.at >= since);

// A walk with Jonas, accepted, moved to start in 10 minutes
const book = async (after) => {
  const startsAt = await nextFree(CID, 'meet', after);
  const r = await call('POST', '/bookings', M.token, { companionId: CID, act: 'walks', startsAt, minutes: 60, place: 'Tempelhofer Feld', note: '' });
  return r.data?.id;
};
const soon = await book(0);
await call('POST', `/companion/bookings/${soon}/accept`, J.token);
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${soon}'`);
const later = await book(2 * 86400);
await call('POST', `/companion/bookings/${later}/accept`, J.token);
sql(`UPDATE bookings SET starts_at = unixepoch() + 7200 WHERE id = '${later}'`);

let t0 = Date.now();
await cron();
const mine = (await notes(M.token)).filter((n) => n.title === 'Your meet-up with Jonas starts soon');
ok(mine.length === 1 && mine[0].go === 'tab:upcoming' && mine[0].body === 'When you meet, show Jonas your 4-digit meet code. You’ll find it on the booking.',
  '10 minutes before: the customer is reminded to show their meet code (opens Bookings)');
const his = (await notes(J.token)).filter((n) => n.title === `Your meet-up with ${first} starts soon`);
ok(his.length === 1 && his[0].go === 'comp:overview' && his[0].body === `When you meet, ask ${first} for their 4-digit meet code and enter it to get paid.`,
  'the companion is reminded to ask for the code, with the customer’s first name (opens their overview)');
const pm = toMax(t0).find((p) => /Treffen/.test(p.title ?? ''));
ok(pm?.title === 'Dein Treffen mit Jonas beginnt gleich' && pm.body === 'Zeig Jonas beim Treffen deinen 4-stelligen Treffcode. Du findest ihn bei der Buchung.',
  `the customer's push is in German, their app's language: “${pm?.title}”`);
const pj = toJonas(t0).find((p) => /meet-up/.test(p.title ?? ''));
ok(pj?.title === `Your meet-up with ${first} starts soon`, `the companion's push is in English, theirs: “${pj?.title}”`);
ok(all(`SELECT reminded_at FROM bookings WHERE id = '${later}'`)[0].reminded_at === null, 'a meet-up 2 hours away isn’t reminded yet');

t0 = Date.now();
await cron();
ok((await notes(M.token)).filter((n) => n.title === 'Your meet-up with Jonas starts soon').length === 1 && !toMax(t0).some((p) => /Treffen/.test(p.title ?? '')),
  'each meet-up is reminded once');
const r = await call('GET', '/bookings', M.token);
ok(/^\d{4}$/.test(r.data.find((b) => b.id === soon)?.otp ?? ''), 'the booking carries the code the app shows at meet-up time');

// A video date (Yuki) starting in 10 minutes: no meet code, so no reminder
const Y = await login('yuki@demo.zeitmit.app');
const yo = (await call('GET', '/companion/bookings', Y.token)).data;
for (const x of [...(yo?.requests ?? []), ...(yo?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, Y.token, { reason: 'Something else' });
const vStart = await nextFree('demo_yuki', 'video', 0);
const v = (await call('POST', '/bookings', M.token, { companionId: 'demo_yuki', act: 'call', startsAt: vStart, minutes: 30, place: '', note: '', boundariesAgreed: true })).data?.id;
await call('POST', `/companion/bookings/${v}/accept`, Y.token);
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${v}'`);
await cron();
ok(!!v && all(`SELECT reminded_at FROM bookings WHERE id = '${v}'`)[0].reminded_at === null, 'a video date gets no meet-code reminder');
await call('POST', `/bookings/${v}/cancel`, M.token, { reason: 'Plans changed' });

// German amounts in a push: a declined request is refunded in full
const third = await book(3 * 86400);
t0 = Date.now();
await call('POST', `/companion/bookings/${third}/decline`, J.token);
await new Promise((res) => setTimeout(res, 600));
const dp = toMax(t0).find((p) => /storniert|abgelehnt|erstattet/i.test(p.body ?? ''));
ok(!!dp && /\d+,\d{2}\u00a0€/.test(dp.body) && !/€\d/.test(dp.body), `amounts in German pushes read “30,80 €”: “${dp?.body}”`);

// Clean up
for (const id of [soon, later]) await call('POST', `/bookings/${id}/cancel`, M.token, { reason: 'Plans changed' });
await call('PATCH', '/me', J.token, { pushToken: null });
mock.close();
console.log(failures ? `\n${failures} checks failed` : '\nAll reminder checks passed');
process.exit(failures ? 1 : 0);
