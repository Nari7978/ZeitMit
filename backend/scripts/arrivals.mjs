// Safer meet-ups: the verified photo from the ID check, "I'm here" with a selfie, "not the same person", the admin's
// view and payment release, and the clean-up. Also that nothing changed for older apps: the meet code still comes
// with the booking and works without "I'm here". Runs against a LOCAL API with the demo companions seeded, e.g.
//   npx wrangler dev --local --test-scheduled --var EXPO_PUSH_URL:http://localhost:8798/push
// Usage: node scripts/arrivals.mjs [api]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const CID = 'demo_jonas'; // in person only
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
const PIXEL = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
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
const photoStatus = async (path, token) => (await fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })).status;
const login = async (email) => {
  const r = await call('POST', '/auth/request-code', null, { email });
  return (await call('POST', '/auth/verify', null, { email, code: r.data.devCode })).data;
};
const promoted = new Set();
/** Admin routes check the role in the database, not only the token: make this test user an admin there. */
const promoteAdmin = (id) => {
  if (promoted.has(id)) return;
  execSync(`npx wrangler d1 execute DB --local --command "UPDATE users SET role = 'admin' WHERE id = '${id}'"`, { stdio: 'pipe' });
  promoted.add(id);
};
const adminToken = (userId) => {
  promoteAdmin(userId);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: userId, email: 'admin@example.com', role: 'admin', scope: 'admin', mfa: true, exp: Math.floor(Date.now() / 1000) + 1800 })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const sign = (id, exp) => crypto.createHmac('sha256', SECRET).update(`photo:${id}:${exp}`).digest('base64url').slice(0, 32);
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const one = (q) => all(q)[0];
const cron = async (hourly = false) => {
  const t = hourly ? Math.floor(Date.now() / 3600000) * 3600000 : Date.now();
  await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${t}`);
  await new Promise((r) => setTimeout(r, 1500));
};
const notes = async (token) => (await call('GET', '/me/notifications', token)).data ?? [];
const upload = async (token, kind) => (await call('POST', '/photos', token, { kind, data: PIXEL, mime: 'image/jpeg' })).data?.id;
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
const leftovers = (await call('GET', '/companion/bookings', J.token)).data;
for (const x of [...(leftovers?.requests ?? []), ...(leftovers?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, J.token, { reason: 'Something else' });
await call('PATCH', '/me', J.token, { language: 'en', pushToken: `ExponentPushToken[jonas-${stamp}]` });
const toJonas = (since) => pushes.filter((p) => p.to === `ExponentPushToken[jonas-${stamp}]` && p.at >= since);

// Admin: an account of its own with an admin session
const Admin = await login(`arrivals-admin+${stamp}@example.com`);
const A = adminToken(Admin.user.id);
const admin = (method, path, body) => call(method, `/admin${path}`, A, body);

// ---------------------------------------------------------------- 1) The verified photo from the ID check
console.log('\n— ID check: a selfie of just the face becomes the verified photo');
const first = `Mia${String(stamp).slice(-5)}`;
const M = await login(`arrivals+${stamp}@example.com`);
await call('PATCH', '/me', M.token, { name: `${first} Muster`, ageConfirmed: true, language: 'de', pushToken: `ExponentPushToken[mia-${stamp}]` });
const toMia = (since) => pushes.filter((p) => p.to === `ExponentPushToken[mia-${stamp}]` && p.at >= since);
const doc = await upload(M.token, 'id');
const face = await upload(M.token, 'face');
ok(!!doc && !!face, 'the app can upload an ID photo and a selfie of just the face');
ok((await photoStatus(`/photos/${face}`)) === 403, 'the selfie is private: no one else can open it');
ok((await photoStatus(`/photos/${face}`, M.token)) === 200, 'its owner can');
const sent = await call('POST', '/me/verification', M.token, { idPhotoId: doc, selfiePhotoId: face });
ok(sent.status === 200 && sent.data?.idStatus === 'pending', 'the check is sent for review');
const queue = (await admin('GET', '/verifications')).data ?? [];
const mine = queue.find((x) => x.id === M.user.id);
ok(mine?.selfieKind === 'face' && !!mine.selfieUrl && !!mine.idPhotoUrl, 'the review team sees both photos and that the selfie is just the face (it will be kept)');
ok((await photoStatus(mine.selfieUrl, A)) === 200 && (await photoStatus(mine.idPhotoUrl, A)) === 200, 'admins can open both');
await admin('POST', `/verifications/${M.user.id}/approve`, { docType: 'id-card', confirmed: ['genuine', 'adult', 'name', 'face'] });
const mrow = one(`SELECT id_status, verified_photo_id, id_doc_photo_id, id_selfie_photo_id FROM users WHERE id = '${M.user.id}'`);
ok(mrow.id_status === 'approved' && mrow.verified_photo_id === face && !mrow.id_doc_photo_id && !mrow.id_selfie_photo_id, 'approved: the selfie is kept as the verified photo');
ok(!one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${doc}'`).n && one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${face}'`).n === 1, 'the ID photo is deleted, the selfie stays');
const me = (await call('GET', '/me', M.token)).data;
ok(typeof me?.verifiedPhotoUrl === 'string' && /^\/photos\/ph_[0-9a-f]+\?exp=\d+&sig=[\w-]{32}$/.test(me.verifiedPhotoUrl), `the app gets a signed link to it: ${me?.verifiedPhotoUrl?.slice(0, 40)}…`);
ok(!('verified_photo_id' in (me ?? {})), 'the raw photo id isn’t sent');
ok((await photoStatus(me.verifiedPhotoUrl)) === 200, 'the signed link opens without logging in (how the app shows it)');
ok((await photoStatus(me.verifiedPhotoUrl.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A')))) === 403, 'a changed signature doesn’t');
const past = Math.floor(Date.now() / 1000) - 60;
ok((await photoStatus(`/photos/${face}?exp=${past}&sig=${sign(face, past)}`)) === 403, 'a signed link that ran out doesn’t');
const soonExp = Math.floor(Date.now() / 1000) + 600;
ok((await photoStatus(`/photos/${face}?exp=${soonExp}&sig=${sign(face, soonExp)}`)) === 200, 'a genuine one that hasn’t run out does');
const other = await upload(M.token, 'avatar');
ok((await photoStatus(`/photos/${doc}?exp=${soonExp}&sig=${sign(doc, soonExp)}`)) !== 200 && (await photoStatus(`/photos/${other}`)) === 200, 'signed links only open verified photos; avatars stay public as before');

console.log('\n— ID check from an older app: a selfie holding the ID is deleted as before');
const O = await login(`arrivals-old+${stamp}@example.com`);
await call('PATCH', '/me', O.token, { name: `Olli${String(stamp).slice(-5)} Alt`, ageConfirmed: true, language: 'en' });
const odoc = await upload(O.token, 'id');
const oself = await upload(O.token, 'id');
ok((await call('POST', '/me/verification', O.token, { idPhotoId: odoc, selfiePhotoId: oself })).status === 200, 'an older app’s check (two ID photos) is accepted');
ok(((await admin('GET', '/verifications')).data ?? []).find((x) => x.id === O.user.id)?.selfieKind === 'id', 'the team sees it’s a selfie holding the ID');
await admin('POST', `/verifications/${O.user.id}/approve`, { docType: 'id-card', confirmed: ['genuine', 'adult', 'name', 'face'] });
const orow = one(`SELECT id_status, verified_photo_id FROM users WHERE id = '${O.user.id}'`);
ok(orow.id_status === 'approved' && orow.verified_photo_id === null, 'approved without a verified photo');
ok(!one(`SELECT COUNT(*) AS n FROM photos WHERE id IN ('${odoc}', '${oself}')`).n, 'both photos are deleted (nothing kept)');
ok((await call('GET', '/me', O.token)).data?.verifiedPhotoUrl === null, 'the app is told there’s no verified photo');

console.log('\n— A rejected check keeps nothing');
const R = await login(`arrivals-rej+${stamp}@example.com`);
const rdoc = await upload(R.token, 'id');
const rface = await upload(R.token, 'face');
await call('POST', '/me/verification', R.token, { idPhotoId: rdoc, selfiePhotoId: rface });
await admin('POST', `/verifications/${R.user.id}/reject`, { reason: 'The photo was too dark.' });
ok(one(`SELECT verified_photo_id FROM users WHERE id = '${R.user.id}'`).verified_photo_id === null && !one(`SELECT COUNT(*) AS n FROM photos WHERE id IN ('${rdoc}', '${rface}')`).n,
  'rejected: both photos are deleted and there’s no verified photo');
ok((await call('POST', '/me/verification', R.token, { idPhotoId: rdoc, selfiePhotoId: rdoc })).status === 400, 'the same photo twice is refused');
const avatarAsSelfie = await upload(R.token, 'avatar');
const rdoc2 = await upload(R.token, 'id');
ok((await call('POST', '/me/verification', R.token, { idPhotoId: rdoc2, selfiePhotoId: avatarAsSelfie })).status === 400, 'a profile picture can’t be sent as the selfie');

// ---------------------------------------------------------------- 2) Companions see who's coming
console.log('\n— Companions see the customer’s verified photo');
const book = async (token, after) => {
  const startsAt = await nextFree(CID, 'meet', after);
  const r = await call('POST', '/bookings', token, { companionId: CID, act: 'walks', startsAt, minutes: 60, place: 'Tempelhofer Feld', note: '' });
  return r.data?.id;
};
const b1 = await book(M.token, 0);
const b2 = await book(O.token, 86400);
let cj = (await call('GET', '/companion/bookings', J.token)).data;
const req1 = cj.requests.find((x) => x.id === b1), req2 = cj.requests.find((x) => x.id === b2);
ok(typeof req1?.verifiedPhotoUrl === 'string' && (await photoStatus(req1.verifiedPhotoUrl)) === 200, 'on the request: the customer’s verified photo opens');
ok(req2 && req2.verifiedPhotoUrl === null, 'a customer verified with an older app has none (shown as before)');
ok(!JSON.stringify(cj).includes(doc) && !JSON.stringify(cj).includes('verified_photo_id'), 'nothing else about the ID check is sent');
const prof = (await call('GET', `/companion/customers/${M.user.id}`, J.token)).data;
ok(typeof prof?.verifiedPhotoUrl === 'string', 'and on the customer’s profile, while the booking is open');
await call('POST', `/companion/bookings/${b1}/accept`, J.token);
await call('POST', `/companion/bookings/${b2}/accept`, J.token);

// ---------------------------------------------------------------- 3) "I'm here"
console.log('\n— “I’m here” with a selfie');
sql(`UPDATE bookings SET starts_at = unixepoch() + 3 * 3600 WHERE id = '${b1}'`);
const early = await call('POST', `/bookings/${b1}/arrive`, M.token, {});
ok(early.status === 409 && /2 hours/.test(early.data?.error ?? ''), `3 hours before: too early (“${early.data?.error}”)`);
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${b1}'`);
const cust0 = (await call('GET', '/bookings', M.token)).data.find((x) => x.id === b1);
ok(/^\d{4}$/.test(cust0?.otp ?? '') && cust0.arrived?.me === null && cust0.arrived?.other === null,
  'the booking still carries the meet code before “I’m here” (older apps show it as before), and says nobody is here yet');
const sel = await upload(M.token, 'arrival');
ok((await call('POST', `/bookings/${b1}/arrive`, J.token, {})).status === 404, 'the companion can’t say “I’m here” as the customer');
const notMine = await upload(O.token, 'arrival');
ok((await call('POST', `/bookings/${b1}/arrive`, M.token, { photoId: notMine })).status === 400, 'someone else’s selfie is refused');
let t0 = Date.now();
const arr1 = await call('POST', `/bookings/${b1}/arrive`, M.token, { photoId: sel, lat: 52.4731, lng: 13.4019, accuracy: 18.4 });
ok(arr1.status === 200 && arr1.data?.me > 0 && arr1.data?.other === null, 'the customer says “I’m here” with a selfie and location');
await new Promise((r) => setTimeout(r, 700));
const jn = (await notes(J.token)).filter((n) => n.title === `${first} is here`);
ok(jn.length === 1 && jn[0].body === `When you meet, ask ${first} for their 4-digit meet code and enter it to get paid.` && jn[0].go === 'comp:overview',
  'the companion is told the customer is here (and to ask for the code)');
ok(toJonas(t0).some((p) => p.title === `${first} is here`), 'by push too');
const row1 = one(`SELECT photo_id, skipped, lat, lng, accuracy FROM arrivals WHERE booking_id = '${b1}' AND side = 'customer'`);
ok(row1.photo_id === sel && row1.skipped === null && Math.abs(row1.lat - 52.4731) < 1e-6 && Math.round(row1.accuracy) === 18, 'the selfie and location are stored with it');
ok((await photoStatus(`/photos/${sel}`)) === 403 && (await photoStatus(`/photos/${sel}`, J.token)) === 403, 'the selfie is private: not even the companion can open it');
ok((await photoStatus(`/photos/${sel}`, A)) === 200, 'admins can');
const again = await upload(M.token, 'arrival');
t0 = Date.now();
await call('POST', `/bookings/${b1}/arrive`, M.token, { photoId: again });
ok(one(`SELECT photo_id FROM arrivals WHERE booking_id = '${b1}' AND side = 'customer'`).photo_id === sel && !one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${again}'`).n,
  'saying it twice keeps the first selfie (the second is deleted)');
await new Promise((r) => setTimeout(r, 500));
ok(!toJonas(t0).some((p) => /is here/.test(p.title ?? '')), 'and the companion isn’t told twice');
cj = (await call('GET', '/companion/bookings', J.token)).data;
const up1 = cj.upcoming.find((x) => x.id === b1);
ok(up1?.arrived?.other > 0 && up1.arrived.me === null, 'the companion’s list shows the customer is here');
ok(!('otp' in (up1 ?? {})) && !JSON.stringify(up1).includes(sel), 'and never the code or the selfie');

t0 = Date.now();
const arr2 = await call('POST', `/companion/bookings/${b1}/arrive`, J.token, { skipped: 'no-camera' });
ok(arr2.status === 200 && arr2.data?.other > 0, 'the companion says “I’m here” without a photo (no camera)');
await new Promise((r) => setTimeout(r, 700));
const mn = (await notes(M.token)).filter((n) => n.title === 'Jonas is here');
ok(mn.length === 1 && mn[0].go === 'tab:upcoming', 'the customer is told the companion is here');
const mp = toMia(t0).find((p) => /Jonas/.test(p.title ?? ''));
ok(mp?.title === 'Jonas ist da' && mp.body === 'Zeig Jonas beim Treffen deinen 4-stelligen Treffcode. Du findest ihn bei der Buchung.', `in German, the customer’s language: “${mp?.title}”`);
ok(one(`SELECT skipped FROM arrivals WHERE booking_id = '${b1}' AND side = 'companion'`).skipped === 'no-camera', 'it’s noted why there’s no photo');
const late = await upload(J.token, 'arrival');
await call('POST', `/companion/bookings/${b1}/arrive`, J.token, { photoId: late, lat: 52.4733, lng: 13.4021, accuracy: 12 });
const row2 = one(`SELECT photo_id, skipped, lat FROM arrivals WHERE booking_id = '${b1}' AND side = 'companion'`);
ok(row2.photo_id === late && row2.skipped === null && row2.lat !== null, 'a selfie taken afterwards replaces the skipped one (with the location)');
const cust1 = (await call('GET', '/bookings', M.token)).data.find((x) => x.id === b1);
ok(cust1.arrived.me > 0 && cust1.arrived.other > 0, 'the customer’s list shows both are here');

// A video date: nothing to check in for
const Y = await login('yuki@demo.zeitmit.app');
const yo = (await call('GET', '/companion/bookings', Y.token)).data;
for (const x of [...(yo?.requests ?? []), ...(yo?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, Y.token, { reason: 'Something else' });
const vStart = await nextFree('demo_yuki', 'video', 0);
const v = (await call('POST', '/bookings', M.token, { companionId: 'demo_yuki', act: 'call', startsAt: vStart, minutes: 30, place: '', note: '', boundariesAgreed: true })).data?.id;
await call('POST', `/companion/bookings/${v}/accept`, Y.token);
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${v}'`);
ok((await call('POST', `/bookings/${v}/arrive`, M.token, {})).status === 409, 'a video date has no “I’m here”');
ok((await call('GET', '/bookings', M.token)).data.find((x) => x.id === v)?.arrived === undefined, 'and shows no arrival state');
await call('POST', `/bookings/${v}/cancel`, M.token, { reason: 'Plans changed' });

// ---------------------------------------------------------------- 4) The meet code works as before
console.log('\n— The meet code works without “I’m here” (older apps, no camera)');
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${b2}'`);
const code2 = (await call('GET', '/bookings', O.token)).data.find((x) => x.id === b2)?.otp;
const vc = await call('POST', `/companion/bookings/${b2}/verify-code`, J.token, { code: code2 });
ok(vc.status === 200 && vc.data?.ok, 'the companion enters the code with nobody having said “I’m here”: paid as before');
ok(one(`SELECT status, pay_status FROM bookings WHERE id = '${b2}'`).status === 'completed', 'the booking is completed');
ok((await call('POST', `/companion/bookings/${b2}/arrive`, J.token, {})).status === 409, '“I’m here” after the code is refused (nothing to wait for)');

// ---------------------------------------------------------------- 5) Not the same person
console.log('\n— “Not the same person”');
const b3 = await book(M.token, 2 * 86400);
await call('POST', `/companion/bookings/${b3}/accept`, J.token);
ok((await call('POST', `/bookings/${b3}/not-same-person`, M.token)).status === 409, 'before the meet-up: can’t be reported yet');
sql(`UPDATE bookings SET starts_at = unixepoch() - 300 WHERE id = '${b3}'`);
const jself = await upload(J.token, 'arrival');
await call('POST', `/companion/bookings/${b3}/arrive`, J.token, { photoId: jself, lat: 52.5200, lng: 13.4050, accuracy: 9 });
const mself = await upload(M.token, 'arrival');
await call('POST', `/bookings/${b3}/arrive`, M.token, { photoId: mself, lat: 52.5203, lng: 13.4054, accuracy: 15 });
const rep = await call('POST', `/bookings/${b3}/not-same-person`, M.token);
ok(rep.status === 200 && rep.data?.ok && !rep.data.already, 'the customer reports that it isn’t the companion from the profile');
const reps = all(`SELECT reporter_id, target_id, reason, booking_id, status FROM reports WHERE booking_id = '${b3}'`);
ok(reps.length === 1 && reps[0].reporter_id === M.user.id && reps[0].target_id === 'demo_jonas' && reps[0].reason === 'Not the person from the profile' && reps[0].status === 'open',
  'a report about the companion, linked to the booking, open for the team');
ok((await call('POST', `/bookings/${b3}/not-same-person`, M.token)).data?.already === true && all(`SELECT id FROM reports WHERE booking_id = '${b3}'`).length === 1, 'reporting twice adds nothing');
ok((await call('GET', '/bookings', M.token)).data.find((x) => x.id === b3)?.reported === true, 'the app knows it was reported');
const crep = await call('POST', `/companion/bookings/${b3}/not-same-person`, J.token);
ok(crep.status === 200 && one(`SELECT reason FROM reports WHERE booking_id = '${b3}' AND reporter_id = 'demo_jonas'`)?.reason === 'Not the person from the booking',
  'the companion can report the customer too');
ok(one(`SELECT pay_status FROM bookings WHERE id = '${b3}'`).pay_status === 'held', 'the payment stays held for the team to decide');

console.log('\n— What the team sees, and paying the companion without the code');
const ar = (await admin('GET', '/reports')).data;
ok(ar?.reports?.some((x) => x.booking_id === b3 && x.reason === 'Not the person from the profile'), 'the report is under Reports, with its booking');
const ev = (await admin('GET', `/bookings/${b3}/meet`)).data;
ok(ev?.customer?.verifiedPhotoUrl === `/photos/${face}` && ev.companion?.photoUrl !== undefined, 'the meet-up view has the customer’s verified photo and the companion’s profile photo to compare with');
ok(ev?.customer?.arrival?.photoUrl === `/photos/${mself}` && ev.companion?.arrival?.photoUrl === `/photos/${jself}`, 'and both “I’m here” selfies');
ok(ev?.apartMetres !== null && ev.apartMetres > 20 && ev.apartMetres < 80, `and how far apart they were: ${ev?.apartMetres} m`);
ok(ev?.reports?.length === 2 && ev.keepDays === 30 && ev.pay === 'held', 'with both reports, and that the selfies are kept 30 days while it’s open');
const list = (await admin('GET', `/bookings?q=${b3}`)).data?.bookings?.[0];
ok(list?.arr_customer > 0 && list.arr_companion > 0 && list.meet_reports === 2, 'the bookings list shows who said “I’m here” and that it was reported');
ok((await call('POST', `/admin/bookings/${b3}/release`, M.token)).status === 403, 'only admins can release a payment');
const b4 = await book(M.token, 3 * 86400);
await call('POST', `/companion/bookings/${b4}/accept`, J.token);
ok((await admin('POST', `/bookings/${b4}/release`)).status === 409, 'a meet-up that hasn’t started can’t be released');
t0 = Date.now();
const rel = await admin('POST', `/bookings/${b3}/release`);
ok(rel.status === 200 && rel.data?.released > 0, 'the team pays the companion without the code');
ok(one(`SELECT status, pay_status FROM bookings WHERE id = '${b3}'`).pay_status === 'released', 'the booking is completed and paid out');
await new Promise((r) => setTimeout(r, 700));
ok((await notes(J.token)).some((n) => n.title === 'Payment released by ZeitMit') && (await notes(M.token)).some((n) => n.title === 'Payment released to Jonas'), 'both sides are told');
ok((await admin('POST', `/bookings/${b3}/release`)).status === 409, 'it can’t be released twice');
await call('POST', `/bookings/${b4}/cancel`, M.token, { reason: 'Plans changed' });

// ---------------------------------------------------------------- 6) Clean-up after a week
console.log('\n— Selfies and locations are deleted after a week');
const day = 86400;
const ago = (days) => `unixepoch() - ${days} * ${day} - 7200`;
sql(`UPDATE bookings SET starts_at = ${ago(8)} WHERE id = '${b1}'`); // confirmed, code never entered: kept 30 days
sql(`UPDATE bookings SET starts_at = ${ago(8)} WHERE id = '${b3}'`); // reported: kept 30 days
// A plain completed meet-up 8 days ago, with a selfie: deleted
const b5 = await book(M.token, 4 * 86400);
await call('POST', `/companion/bookings/${b5}/accept`, J.token);
sql(`UPDATE bookings SET starts_at = unixepoch() - 600 WHERE id = '${b5}'`);
const s5 = await upload(M.token, 'arrival');
await call('POST', `/bookings/${b5}/arrive`, M.token, { photoId: s5, lat: 52.5, lng: 13.4 });
const code5 = (await call('GET', '/bookings', M.token)).data.find((x) => x.id === b5)?.otp;
await call('POST', `/companion/bookings/${b5}/verify-code`, J.token, { code: code5 });
sql(`UPDATE bookings SET starts_at = ${ago(8)} WHERE id = '${b5}'`);
const orphanOld = await upload(M.token, 'arrival');
const orphanNew = await upload(M.token, 'arrival');
sql(`UPDATE photos SET created_at = unixepoch() - 2 * ${day} WHERE id = '${orphanOld}'`);
await cron(true);
const c5 = one(`SELECT photo_id, lat, cleared_at, at FROM arrivals WHERE booking_id = '${b5}' AND side = 'customer'`);
ok(c5.photo_id === null && c5.lat === null && c5.cleared_at > 0 && c5.at > 0, 'a meet-up 8 days ago: the selfie and location are gone, the time stays');
ok(!one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${s5}'`).n, 'the photo itself is deleted');
ok(one(`SELECT photo_id FROM arrivals WHERE booking_id = '${b3}' AND side = 'customer'`).photo_id === mself, 'a reported one is kept (up to 30 days)');
ok(one(`SELECT photo_id FROM arrivals WHERE booking_id = '${b1}' AND side = 'customer'`).photo_id === sel, 'so is one whose payment still waits for a decision');
ok(!one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${orphanOld}'`).n && one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${orphanNew}'`).n === 1,
  'a selfie never sent with “I’m here” is deleted after a day (a fresh one stays)');
sql(`UPDATE bookings SET starts_at = ${ago(31)} WHERE id IN ('${b1}', '${b3}')`);
await cron(true);
ok(one(`SELECT photo_id FROM arrivals WHERE booking_id = '${b3}' AND side = 'customer'`).photo_id === null
  && one(`SELECT photo_id FROM arrivals WHERE booking_id = '${b1}' AND side = 'customer'`).photo_id === null, 'after 30 days they go too');
ok(!one(`SELECT COUNT(*) AS n FROM photos WHERE id IN ('${sel}', '${mself}', '${jself}', '${late}')`).n, 'with their photos');
const ev2 = (await admin('GET', `/bookings/${b3}/meet`)).data;
ok(ev2?.customer?.arrival?.cleared === true && ev2.customer.arrival.photoUrl === null && ev2.customer.arrival.at > 0, 'the team then sees the time only');

// ---------------------------------------------------------------- 7) Deleting the account
console.log('\n— Deleting the account deletes the verified photo');
await admin('POST', `/bookings/${b1}/refund`);
const del = await call('DELETE', '/me', M.token);
ok(del.status === 200, 'the customer asks to delete their account');
ok(one(`SELECT verified_photo_id FROM users WHERE id = '${M.user.id}'`).verified_photo_id === null && !one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${face}'`).n,
  'the verified photo is deleted right away');

await call('PATCH', '/me', J.token, { pushToken: null });
mock.close();
console.log(failures ? `\n${failures} checks failed` : '\nAll arrival checks passed');
process.exit(failures ? 1 : 0);
