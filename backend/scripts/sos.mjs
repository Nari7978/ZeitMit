// SOS at meet-ups against the LOCAL API: it works whether a check-in runs or not, it survives the meet code (entered
// when they meet, not when they part), the trusted contact can be saved and gets an automatic email (free), pressing
// again is the same SOS, "I'm safe now" ends it, and the admin panel counts it. Runs like the other suites:
//   npx wrangler dev --local --test-scheduled --var EXPO_PUSH_URL:http://localhost:8798/push
// Usage: node scripts/sos.mjs [api]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const CID = 'demo_jonas'; // in person only
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures++; };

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
const one = (q) => all(q)[0];
const adminToken = (userId) => {
  sql(`UPDATE users SET role = 'admin' WHERE id = '${userId}'`);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: userId, email: 'admin@example.com', role: 'admin', scope: 'admin', mfa: true, exp: Math.floor(Date.now() / 1000) + 1800 })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const cron = async (hourly = false) => {
  const t = hourly ? Math.floor(Date.now() / 3600000) * 3600000 : Date.now();
  await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${t}`);
  await new Promise((r) => setTimeout(r, 1500));
};
const nextFree = async (cid, after = 0) => {
  const k = (await call('GET', `/companions/${cid}/availability`)).data.kinds.meet;
  for (const [s, e] of k.open) {
    const start = Math.ceil(Math.max(s, k.earliest + after) / 900) * 900;
    if (e - start >= 3600) return start;
  }
  return null;
};
const events = (ticketId) => all(`SELECT body FROM ticket_events WHERE ticket_id = '${ticketId}' ORDER BY created_at`).map((x) => x.body);

const stamp = Date.now();
const J = await login('jonas@demo.zeitmit.app');
const leftovers = (await call('GET', '/companion/bookings', J.token)).data;
for (const x of [...(leftovers?.requests ?? []), ...(leftovers?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, J.token, { reason: 'Something else' });
const Admin = await login(`sos-admin+${stamp}@example.com`);
const A = adminToken(Admin.user.id);
const S = await login(`sos+${stamp}@example.com`);
const first = `Sara${String(stamp).slice(-4)}`;
await call('PATCH', '/me', S.token, { name: `${first} Muster`, ageConfirmed: true, language: 'de', pushToken: `ExponentPushToken[sara-${stamp}]` });
sql(`UPDATE users SET id_status = 'approved' WHERE id = '${S.user.id}'`);
// A meet-up that started 10 minutes ago (moved there in the database: the companion's free times are in the future).
const book = async () => {
  const startsAt = await nextFree(CID);
  const r = await call('POST', '/bookings', S.token, { companionId: CID, act: 'walks', startsAt, minutes: 60, place: 'Tempelhofer Feld', note: '' });
  await call('POST', `/companion/bookings/${r.data?.id}/accept`, J.token);
  sql(`UPDATE bookings SET starts_at = unixepoch() - 600 WHERE id = '${r.data?.id}'`);
  return r.data?.id;
};

// ---------------------------------------------------------------- the trusted contact, saved
console.log('\n— The trusted contact, saved for next time');
let r = await call('PUT', '/safety/contact', S.token, { name: 'Mama', phone: '0151 2345678', email: 'not-an-email' });
ok(r.status === 400, `a wrong email address is refused (${r.status})`);
r = await call('PUT', '/safety/contact', S.token, { name: 'Mama', phone: '' });
ok(r.status === 400, `a phone number is needed (${r.status})`);
r = await call('PUT', '/safety/contact', S.token, { name: 'Mama', phone: '0151 2345678', email: `Mama+${stamp}@Example.com ` });
ok(r.status === 200 && (await call('GET', '/safety/contact', S.token)).data?.email === `mama+${stamp}@example.com`, 'saved: name, phone and email (tidied)');

// ---------------------------------------------------------------- SOS without a check-in
console.log('\n— SOS at a meet-up without a check-in');
const bk = await book();
ok(!!bk, 'a meet-up that’s on right now');
const t0 = Date.now();
r = await call('POST', '/safety/sos', S.token, { bookingId: bk, lat: 52.4731, lng: 13.4012 });
const sos = r.data;
ok(r.status === 200 && sos?.ok && /^sos_/.test(sos.id ?? '') && sos.again === false, `SOS works without a check-in (${r.status})`);
ok(sos?.contactName === 'Mama' && ['sent', 'failed'].includes(sos?.contactMail), `the saved contact was used, and the email tried (${sos?.contactMail})`);
ok(sos?.checkin?.status === 'sos' && sos.checkin.share === true && sos.checkin.contactName === 'Mama' && !!sos.checkin.shareUrl, 'a check-in was started for it: SOS, location shared, with a live link');
const ck = one(`SELECT * FROM checkins WHERE id = '${sos?.checkin?.id}'`);
ok(ck?.booking_id === bk && ck.contact_email === `mama+${stamp}@example.com` && ck.last_lat === 52.4731, 'the check-in has the meet-up, the contact’s email and the location');
const ev = one(`SELECT * FROM sos_events WHERE id = '${sos?.id}'`);
ok(ev?.booking_id === bk && ev.checkin_id === ck?.id && ev.lat === 52.4731 && !!ev.ticket_id && ev.contact_mail !== null, 'the SOS is recorded: meet-up, check-in, location, ticket, email result');
const tk = one(`SELECT * FROM tickets WHERE id = '${ev?.ticket_id}'`);
ok(tk?.priority === 'urgent' && tk.category === 'safety' && tk.booking_id === bk, 'an urgent safety ticket for the team, with the booking');
ok(events(ev?.ticket_id).some((b) => b.includes('Trusted contact: Mama (0151 2345678)')) && events(ev?.ticket_id).some((b) => b.includes('emailed automatically') || b.includes('didn’t go out')), 'the ticket says who the contact is and whether the email went out');
await new Promise((res) => setTimeout(res, 800));
ok(pushes.some((p) => p.to === `ExponentPushToken[sara-${stamp}]` && p.at >= t0), 'the person gets the automatic “we got your alert” push');
const live = await (await fetch(sos.checkin.shareUrl, { headers: { 'Accept-Language': 'en' } })).text();
ok(live.includes('SOS pressed') && live.includes('tel:112'), 'the contact’s live page shows the SOS and a 112 button');

r = await call('POST', '/safety/sos', S.token, { bookingId: bk, lat: 52.4740, lng: 13.4020 });
ok(r.data?.id === sos?.id && r.data.again === true && one(`SELECT presses FROM sos_events WHERE id = '${sos?.id}'`).presses === 2, 'pressed again: the same SOS (no second email), counted twice');
ok(events(ev?.ticket_id).some((b) => b.startsWith('SOS pressed again')), 'the ticket notes the second press with the new location');
r = await call('POST', `/safety/sos/${sos?.id}/location`, S.token, { lat: 52.4755, lng: 13.4033 });
ok(r.status === 200 && one(`SELECT lat FROM sos_events WHERE id = '${sos?.id}'`).lat === 52.4755 && one(`SELECT last_lat FROM checkins WHERE id = '${ck?.id}'`).last_lat === 52.4755, 'a fresher location updates the SOS and the live page');
r = await call('POST', `/safety/sos/${sos?.id}/location`, J.token, { lat: 1, lng: 1 });
ok(r.status === 404, `nobody else can touch it (${r.status})`);
r = await call('GET', '/safety/sos/current', S.token);
ok(r.data?.id === sos?.id && r.data.contactName === 'Mama', 'the app finds the open SOS again after a restart');

// ---------------------------------------------------------------- the admin panel
console.log('\n— The admin panel counts it');
r = await call('GET', '/admin/sos', A);
const row = r.data?.events?.find((x) => x.id === sos?.id);
ok(r.status === 200 && r.data.counts.day >= 1 && r.data.counts.week >= r.data.counts.day && r.data.counts.month >= r.data.counts.week && r.data.counts.open >= 1, `counts: ${JSON.stringify(r.data?.counts)}`);
ok(row?.open === true && row.presses === 2 && row.person.name === `${first} Muster` && row.person.role === 'Customer' && row.meet?.with === 'Jonas', 'each SOS: who, as a customer, meeting Jonas, pressed twice, open');
ok(row?.map === 'https://maps.google.com/?q=52.4755,13.4033' && row.contact?.name === 'Mama' && ['sent', 'failed'].includes(row.contact.mail) && /^ZT-\d+$/.test(row.ticket?.number ?? ''), 'with the map link, the contact and the email result, and its ticket');
ok(((await call('GET', '/admin/stats', A)).data?.openSos ?? 0) >= 1, 'the menu badge counts open SOS');
ok((await call('GET', '/admin/sos', S.token)).status === 403, 'only admins see it');

// ---------------------------------------------------------------- I'm safe now
console.log('\n— “I’m safe now”');
r = await call('POST', `/safety/sos/${sos?.id}/safe`, S.token);
ok(r.status === 200 && one(`SELECT safe_at FROM sos_events WHERE id = '${sos?.id}'`).safe_at > 0, 'the SOS is marked safe');
ok(one(`SELECT status FROM checkins WHERE id = '${ck?.id}'`).status === 'active', 'the check-in goes back to normal');
ok(events(ev?.ticket_id).some((b) => b.includes('pressed “I’m safe now”')), 'the ticket says so (it stays open for the team)');
ok((await call('GET', '/safety/sos/current', S.token)).data === null, 'no open SOS any more');
ok((await call('GET', '/admin/sos', A)).data?.events?.find((x) => x.id === sos?.id)?.open === false, 'the admin panel shows it as closed');
r = await call('POST', '/safety/sos', S.token, { bookingId: bk });
const sos2 = r.data;
ok(sos2?.id && sos2.id !== sos?.id && sos2.again === false, 'a new SOS after “safe” is a new one');
r = await call('POST', `/safety/checkins/${ck?.id}/ok`, S.token);
ok(r.status === 200 && one(`SELECT safe_at FROM sos_events WHERE id = '${sos2?.id}'`).safe_at > 0, '“I’m OK” on the check-in also means safe');

// ---------------------------------------------------------------- the meet code doesn't end the check-in
console.log('\n— The check-in keeps running after the meet code');
const code = one(`SELECT meet_code FROM bookings WHERE id = '${bk}'`).meet_code;
r = await call('POST', `/companion/bookings/${bk}/verify-code`, J.token, { code });
ok(r.status === 200 && one(`SELECT status FROM bookings WHERE id = '${bk}'`).status === 'completed', 'Jonas entered the meet code: the booking is completed');
r = await call('GET', '/safety/checkins/active', S.token);
ok(r.data?.id === ck?.id && r.data.status === 'active', 'the check-in is still on (it used to end here, taking the SOS button with it)');
await call('POST', `/safety/checkins/${ck?.id}/end`, S.token);
r = await call('POST', '/safety/checkins', S.token, { bookingId: bk, contactName: 'Mama', contactPhone: '0151 2345678', contactEmail: `mama+${stamp}@example.com`, every: 30 });
ok(r.status === 201 && r.data.contactEmail === `mama+${stamp}@example.com`, `a check-in can start after meeting too (${r.status})`);
const ck2 = r.data;
r = await call('POST', '/safety/checkins', S.token, { bookingId: bk, contactName: 'Mama', contactPhone: '0151 2345678', contactEmail: 'nope' });
ok(r.status === 400, `a check-in with a wrong email address is refused (${r.status})`);
// Companions can have two meet-ups in a day: a check-in still running from the earlier one mustn't take over this SOS.
const earlier = await book();
sql(`UPDATE bookings SET starts_at = unixepoch() - 4 * 3600 WHERE id = '${earlier}'`);
sql(`INSERT INTO checkins (id, user_id, booking_id, contact_name, contact_phone, every_min, status, share_token) VALUES ('ck_earlier_${stamp}', '${J.user.id}', '${earlier}', 'Old contact', '0151 1111111', 30, 'active', 'earlier${stamp}')`);
r = await call('POST', '/safety/sos', J.token, { bookingId: bk, lat: 52.47, lng: 13.40 });
ok(r.status === 200 && r.data.checkin?.id !== `ck_earlier_${stamp}` && r.data.checkin?.otherName === first && one(`SELECT booking_id FROM sos_events WHERE id = '${r.data.id}'`).booking_id === bk, 'the companion can press SOS at the same meet-up, after the code too (not filed under an earlier meet-up)');
await call('POST', `/safety/sos/${r.data.id}/safe`, J.token);

// ---------------------------------------------------------------- a missed check-in emails the contact
console.log('\n— A missed check-in');
sql(`UPDATE checkins SET next_due = unixepoch() - 700 WHERE id = '${ck2?.id}'`);
await cron();
const mt = one(`SELECT id FROM tickets WHERE source = 'checkin' AND source_ref = '${ck2?.id}'`);
ok(one(`SELECT status FROM checkins WHERE id = '${ck2?.id}'`).status === 'alerted' && !!mt, 'escalated: alerted, with a ticket');
ok(events(mt?.id).some((b) => b.includes(`mama+${stamp}@example.com`)), 'and the contact was emailed (or the ticket says it didn’t go out)');
await call('POST', `/safety/checkins/${ck2?.id}/end`, S.token);

// ---------------------------------------------------------------- no meet-up right now
console.log('\n— SOS with no meet-up');
const N = await login(`sos-none+${stamp}@example.com`);
r = await call('POST', '/safety/sos', N.token, {});
ok(r.status === 200 && r.data.checkin === null && r.data.contactMail === 'none', 'still alerts the team (no check-in, no contact)');
const nt = one(`SELECT t.priority, t.source FROM sos_events s JOIN tickets t ON t.id = s.ticket_id WHERE s.id = '${r.data.id}'`);
ok(nt?.priority === 'urgent' && nt.source === 'sos', 'with an urgent ticket of its own');
await call('POST', `/safety/sos/${r.data.id}/safe`, N.token);

// ---------------------------------------------------------------- clean-up and retention
console.log('\n— Kept for a year, the location for 30 days');
sql(`UPDATE sos_events SET created_at = unixepoch() - 31 * 86400 WHERE id = '${sos2?.id}'`);
sql(`UPDATE sos_events SET created_at = unixepoch() - 366 * 86400 WHERE id = '${sos?.id}'`);
await cron(true);
ok(one(`SELECT lat FROM sos_events WHERE id = '${sos2?.id}'`)?.lat === null, 'after 30 days the location goes');
ok(!one(`SELECT id FROM sos_events WHERE id = '${sos?.id}'`), 'after a year the record goes');
r = await call('DELETE', '/safety/contact', S.token);
ok(r.status === 200 && (await call('GET', '/safety/contact', S.token)).data === null, 'the saved contact can be removed');

mock.close();
console.log(failures ? `\n${failures} SOS check(s) failed` : '\nAll SOS checks passed');
process.exit(failures ? 1 : 0);
