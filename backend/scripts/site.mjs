// The website's contact form and waitlist (routes/site.ts). Runs against a LOCAL API that sends email to the mock
// Brevo this script starts on port 9998, with a team address:
//   npx wrangler dev --port 8787 --test-scheduled --var BREVO_API_KEY:test --var EMAIL_FROM_ADDRESS:hello@zeitmit.app \
//     --var BREVO_API_BASE:http://localhost:9998 --var ADMIN_EMAILS:team@example.com
// Usage: node scripts/site.mjs [api]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const TEAM = 'team@example.com';
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures++; };

// Mock Brevo: keeps every email the API sends.
const sent = [];
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; }).on('end', () => {
    if (req.method === 'POST' && req.url === '/v3/smtp/email') {
      const m = JSON.parse(body);
      for (const to of m.to) sent.push({ to: to.email, subject: m.subject, text: m.textContent, replyTo: m.replyTo?.email, at: Date.now() });
      res.writeHead(201, { 'Content-Type': 'application/json' }).end('{"messageId":"x"}');
    } else res.writeHead(404).end();
  });
});
await new Promise((r) => mock.listen(9998, r));

const call = async (method, path, token, body, raw) => {
  const res = await fetch(BASE + path, {
    method, body: raw ?? (body ? JSON.stringify(body) : undefined),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const textBody = await res.text();
  let data = null; try { data = JSON.parse(textBody); } catch { /* an HTML page */ }
  return { status: res.status, data, text: textBody };
};
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const mail = async (to, re, since, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = sent.find((m) => m.to === to && m.at >= since && re.test(m.subject));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
};
const quiet = (ms = 1200) => new Promise((r) => setTimeout(r, ms));
/** Lets the same sender (every request here comes from 127.0.0.1) send again. */
const freshSender = () => sql('UPDATE site_messages SET ip_hash = NULL');

const stamp = Date.now();
const who = (tag) => `${tag}+${stamp}@example.com`;
freshSender();

// Contact form
const form = { lang: 'de', name: 'Mia Muster', email: who('Mia'), topic: 'companions', message: 'Hallo! Wie werde ich Begleitperson?', consent: 'on', website: '' };
let t0 = Date.now();
let r = await call('POST', '/site/contact', null, form);
ok(r.status === 200 && r.data?.ok, 'a contact message is accepted');
const stored = all(`SELECT * FROM site_messages WHERE email = '${who('mia')}'`)[0];
ok(stored?.kind === 'contact' && stored.status === 'new' && stored.topic === 'companions' && stored.name === 'Mia Muster' && stored.lang === 'de', 'it is stored as new, with topic and language (email in lower case)');
ok(stored?.ip_hash && /^[0-9a-f]{64}$/.test(stored.ip_hash) && !stored.ip_hash.includes('127'), 'the sender is kept only as a hash');
let m = await mail(TEAM, /^Website · Companion: Mia Muster$/, t0);
ok(!!m, 'the team gets an email with the topic and name in the subject');
ok(m?.replyTo === who('mia') && m?.text.includes('Wie werde ich Begleitperson?') && m?.text.includes(who('mia')), 'the email has the message, and replying goes to the sender');

t0 = Date.now();
r = await call('POST', '/site/contact', null, { ...form, email: who('bot'), website: 'https://spam.example' });
ok(r.status === 200, 'a bot that fills the hidden field gets "ok"…');
await quiet();
ok(!all(`SELECT id FROM site_messages WHERE email = '${who('bot')}'`).length && !sent.some((x) => x.at >= t0), '…but nothing is stored or sent');

for (const [bad, label] of [
  [{ email: 'not-an-email' }, 'a wrong email address'], [{ consent: '' }, 'no tick for the privacy notice'],
  [{ message: ' ' }, 'an empty message'], [{ name: '   ' }, 'no name'],
]) {
  r = await call('POST', '/site/contact', null, { ...form, ...bad });
  ok(r.status === 400 && r.data?.error, `${label} is refused (400)`);
}
for (const consent of [true, 'yes']) {
  r = await call('POST', '/site/contact', null, { ...form, email: who(`consent${consent}`), consent });
  ok(r.status === 200, `the privacy tick sent as ${JSON.stringify(consent)} is accepted`);
}
r = await call('POST', '/site/contact', null, { ...form, email: who('noconsent'), consent: false });
ok(r.status === 400, 'the tick sent as false is refused (400)');
r = await call('POST', '/site/contact', null, null, '{not json');
ok(r.status === 400, 'a broken request body is refused (400)');

r = await call('POST', '/site/contact', null, { ...form, email: who('topic'), topic: 'nonsense', name: 'Line\nBreak' });
const odd = all(`SELECT topic, name FROM site_messages WHERE email = '${who('topic')}'`)[0];
ok(r.status === 200 && odd?.topic === 'customers' && odd?.name === 'Line Break', 'an unknown topic counts as a customer message; a name stays on one line');

t0 = Date.now();
r = await call('POST', '/site/contact', null, { ...form, email: who('safe'), topic: 'safety', message: 'Jemand hat mich bedrängt.' });
m = await mail(TEAM, /^Website · Safety: Mia Muster$/, t0);
ok(r.status === 200 && m?.replyTo === who('safe'), 'a safety message reaches the team as a safety alert, with Reply-To');

// Hourly limit per sender: 5 contact messages
freshSender();
const codes = [];
for (let i = 0; i < 6; i++) codes.push((await call('POST', '/site/contact', null, { ...form, email: who(`many${i}`) })).status);
ok(codes.slice(0, 5).every((s) => s === 200) && codes[5] === 429, `the 6th message within an hour is refused (429): ${codes.join(',')}`);
freshSender();

// Waitlist: double opt-in
const wl = who('Lea');
t0 = Date.now();
r = await call('POST', '/site/waitlist', null, { lang: 'de', email: wl, website: '' });
ok(r.status === 200 && r.data?.ok, 'a waitlist signup is accepted');
let row = all(`SELECT * FROM site_messages WHERE kind = 'waitlist' AND email = '${wl.toLowerCase()}'`)[0];
ok(row?.status === 'unconfirmed' && row.token_hash, 'it waits for confirmation');
m = await mail(wl.toLowerCase(), /^Bitte bestätige deine Anmeldung zur ZeitMit-Warteliste$/, t0);
const link = m?.text.match(/https?:\/\/\S+\/site\/confirm\/([0-9a-f]{48})/);
ok(!!link, 'a German confirmation email with a link goes to the address');
ok(!sent.some((x) => x.to === TEAM && x.at >= t0), 'the team isn’t emailed about signups');
const path = link ? new URL(link[0]).pathname : '/site/confirm/none';
ok(!m?.text.includes(row?.token_hash ?? '#'), 'the link’s token isn’t what’s stored (only its hash is)');

r = await call('GET', path);
ok(r.status === 200 && r.text.includes('Ja, bestätigen') && r.text.includes('<form method="post"'), 'opening the link shows a page with a confirm button');
ok(all(`SELECT status FROM site_messages WHERE id = '${row?.id}'`)[0]?.status === 'unconfirmed', 'just opening it doesn’t confirm (mail scanners open links)');
r = await call('POST', path);
ok(r.status === 200 && r.text.includes('Danke, du bist auf der Warteliste!') && r.text.includes('https://zeitmit.pages.dev/'), 'the button confirms, and the page links back to the website');
row = all(`SELECT * FROM site_messages WHERE id = '${row?.id}'`)[0];
ok(row?.status === 'confirmed' && row.confirmed_at && !row.token_hash, 'the address is confirmed and the link used up');
r = await call('GET', path);
ok(r.status === 404 && r.text.includes('gilt nicht mehr') === false && r.text.includes('no longer works'), 'the used link says it no longer works (in the browser’s language)');

t0 = Date.now();
r = await call('POST', '/site/waitlist', null, { lang: 'de', email: wl });
await quiet();
ok(r.status === 200 && !sent.some((x) => x.at >= t0) && all(`SELECT COUNT(*) AS n FROM site_messages WHERE email = '${wl.toLowerCase()}'`)[0].n === 1,
  'signing up again once confirmed: same answer, no email, still one entry');

const en = who('Sam');
t0 = Date.now();
await call('POST', '/site/waitlist', null, { lang: 'en', email: en });
const first = await mail(en.toLowerCase(), /^Please confirm your spot on the ZeitMit waitlist$/, t0);
ok(!!first, 'an English signup gets the email in English');
t0 = Date.now();
await call('POST', '/site/waitlist', null, { lang: 'en', email: en });
await quiet();
ok(!sent.some((x) => x.at >= t0), 'asking again within 10 minutes sends no second email');
sql(`UPDATE site_messages SET sent_at = sent_at - 700 WHERE email = '${en.toLowerCase()}'`);
t0 = Date.now();
await call('POST', '/site/waitlist', null, { lang: 'en', email: en });
const second = await mail(en.toLowerCase(), /waitlist/, t0);
ok(!!second && second.text !== first?.text, 'later it sends a new link…');
const oldPath = new URL(first.text.match(/https?:\/\/\S+\/site\/confirm\/[0-9a-f]{48}/)[0]).pathname;
r = await call('POST', oldPath);
ok(r.status === 404, '…and the old link stops working');

r = await call('POST', '/site/waitlist', null, { email: 'nope' });
ok(r.status === 400, 'a wrong email address is refused (400)');
r = await call('POST', '/site/waitlist', null, { email: who('wlbot'), website: 'x' });
await quiet(600);
ok(r.status === 200 && !all(`SELECT id FROM site_messages WHERE email = '${who('wlbot')}'`).length, 'a bot signup is dropped quietly');
r = await call('GET', '/site/confirm/abc');
ok(r.status === 404, 'a made-up link is refused');

// Admin panel → Website
const login = async (email) => {
  const t = Date.now();
  let res = await call('POST', '/auth/request-code', null, { email });
  let code = res.data?.devCode;
  for (let i = 0; !code && i < 40; i++) { code = sent.find((x) => x.to === email && x.at >= t && /is your ZeitMit code$/.test(x.subject))?.subject.slice(0, 6); if (!code) await quiet(150); }
  return (await call('POST', '/auth/verify', null, { email, code })).data;
};
const user = await login(who('staff'));
// Admin routes check the role in the database, not only the token.
execSync(`npx wrangler d1 execute DB --local --command "UPDATE users SET role = 'admin' WHERE id = '${user.user.id}'"`, { stdio: 'pipe' });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.user.id, email: 'admin@example.com', role: 'admin', scope: 'admin', mfa: true, exp: Math.floor(Date.now() / 1000) + 1800 })}`;
const admin = `${head}.${crypto.createHmac('sha256', process.env.JWT_SECRET ?? 'local-dev-secret-change-me').update(head).digest('base64url')}`;

r = await call('GET', '/admin/site?kind=contact', user.token);
ok(r.status === 403, 'people who aren’t admins can’t read messages');
r = await call('GET', '/admin/site?kind=contact');
ok(r.status === 401, 'nor can anyone signed out');
const stats0 = (await call('GET', '/admin/stats', admin)).data;
r = await call('GET', '/admin/site?kind=contact', admin);
const mine = r.data?.rows.find((x) => x.email === who('mia'));
ok(r.status === 200 && mine && mine.message.includes('Begleitperson') && r.data.counts.new === stats0.siteNew, 'admins see new messages; the menu badge counts them');
r = await call('POST', `/admin/site/${mine?.id}/done`, admin);
ok(r.status === 200, 'a message can be marked done');
ok((await call('GET', '/admin/stats', admin)).data.siteNew === stats0.siteNew - 1, '…and leaves the badge count');
ok(!(await call('GET', '/admin/site?kind=contact', admin)).data.rows.some((x) => x.id === mine?.id)
  && (await call('GET', '/admin/site?kind=contact&show=all', admin)).data.rows.some((x) => x.id === mine?.id && x.status === 'done'), 'it moves from New to All');
r = await call('GET', '/admin/site?kind=waitlist', admin);
const lea = r.data?.rows.find((x) => x.email === wl.toLowerCase());
ok(lea && r.data.counts.confirmed >= 1 && !r.data.rows.some((x) => x.email === en.toLowerCase()), 'the waitlist shows confirmed addresses only');
ok((await call('GET', '/admin/site?kind=waitlist&show=unconfirmed', admin)).data.rows.some((x) => x.email === en.toLowerCase()), 'unconfirmed ones are listed separately');
r = await call('DELETE', `/admin/site/${lea?.id}`, admin);
ok(r.status === 200 && !all(`SELECT id FROM site_messages WHERE id = '${lea?.id}'`).length, 'an address can be deleted for good');
ok((await call('POST', '/admin/site/nope/done', admin)).status === 404, 'marking something that isn’t there: 404');

// Clean-up from the cron (about once an hour): old sender hashes, year-old messages, unconfirmed signups after 30 days
const day = 86400;
const nowS = Math.floor(Date.now() / 1000);
sql(`INSERT INTO site_messages (id, kind, status, email, message, ip_hash, created_at) VALUES
  ('t_old_${stamp}', 'contact', 'done', 'old@example.com', 'x', 'h1', ${nowS - 366 * day}),
  ('t_keep_${stamp}', 'contact', 'new', 'keep@example.com', 'x', 'h2', ${nowS - 2 * day}),
  ('t_unc_${stamp}', 'waitlist', 'unconfirmed', 'unc${stamp}@example.com', NULL, NULL, ${nowS - 31 * day}),
  ('t_conf_${stamp}', 'waitlist', 'confirmed', 'conf${stamp}@example.com', NULL, NULL, ${nowS - 400 * day})`);
// The cron at a full hour (time in milliseconds), so the hourly clean-up runs.
const hour = Math.floor(Date.now() / 3600000) * 3600000;
await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${hour}`);
await quiet(1500);
const left = all(`SELECT id, ip_hash FROM site_messages WHERE id LIKE 't_%_${stamp}'`);
ok(!left.some((x) => x.id === `t_old_${stamp}`), 'contact messages older than a year are deleted');
ok(left.some((x) => x.id === `t_keep_${stamp}` && x.ip_hash === null), 'newer ones stay, without the sender hash after a day');
ok(!left.some((x) => x.id === `t_unc_${stamp}`), 'unconfirmed signups are deleted after 30 days');
ok(left.some((x) => x.id === `t_conf_${stamp}`), 'confirmed signups stay until launch');

mock.close();
console.log(failures ? `\n${failures} checks failed` : '\nAll site checks passed');
process.exit(failures ? 1 : 0);
