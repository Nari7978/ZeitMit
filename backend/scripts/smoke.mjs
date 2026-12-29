// End-to-end smoke test against a running API (local `npm run dev` or the deployed Worker).
// Needs DEV_LOGIN_CODES = "true" and the demo companions (`npm run seed:demo:local`).
// Usage: node scripts/smoke.mjs [baseUrl]
// Admin steps sign a session with JWT_SECRET (defaults to the local .dev.vars value).
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
const BASE = process.argv[2] ?? 'http://localhost:8787';
let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) failures++;
};

async function call(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function login(email) {
  const r = await call('POST', '/auth/request-code', null, { email });
  const v = await call('POST', '/auth/verify', null, { email, code: r.data.devCode });
  return v.data;
}

/** Admin session for an existing user (signed like the API does). */
const promoted = new Set();
/** Admin routes check the role in the database, not only the token: make this test user an admin there. */
const promoteAdmin = (id) => {
  if (promoted.has(id)) return;
  execSync(`npx wrangler d1 execute DB --local --command "UPDATE users SET role = 'admin' WHERE id = '${id}'"`, { stdio: 'pipe' });
  promoted.add(id);
};
function adminToken(userId) {
  promoteAdmin(userId);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: userId, email: 'admin@example.com', role: 'admin', scope: 'admin', mfa: true, exp: Math.floor(Date.now() / 1000) + 600 })}`;
  const sig = crypto.createHmac('sha256', process.env.JWT_SECRET ?? 'local-dev-secret-change-me').update(head).digest('base64url');
  return `${head}.${sig}`;
}
const PIXEL = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
/** Uploads ID + selfie and has an admin approve them. */
async function verifyId(user) {
  const doc = await call('POST', '/photos', user.token, { kind: 'id', data: PIXEL });
  const selfie = await call('POST', '/photos', user.token, { kind: 'id', data: PIXEL });
  const sub = await call('POST', '/me/verification', user.token, { idPhotoId: doc.data.id, selfiePhotoId: selfie.data.id });
  const dec = await call('POST', `/admin/verifications/${user.user.id}/approve`, adminToken(user.user.id), { docType: 'id-card', confirmed: ['genuine', 'adult', 'name', 'face'] });
  return { sub, dec, doc: doc.data, selfie: selfie.data };
}

const health = await call('GET', '/');
ok(health.status === 200 && health.data.ok, 'health check');

const list = await call('GET', '/companions');
ok(list.status === 200 && list.data.filter((c) => c.id.startsWith('demo_')).length === 8, `lists approved companions (${list.data?.length}, 8 demo)`);

const stamp = Date.now();
const customer = await login(`mira+${stamp}@example.com`);
ok(!!customer.token && customer.isNew, 'customer signs up with email code');
const T = customer.token;

const wrong = await call('POST', '/auth/verify', null, { email: 'nobody@example.com', code: '000000' });
ok(wrong.status === 400, 'rejects unknown/expired code');

const noAge = await call('GET', '/companions/demo_kai');
// The first open time with room for the 2-hour bookings below, at least 3 hours away: the meet code only works from
// 2 hours before, and entering it would complete the booking before the chat checks below (which need it open).
const open2 = noAge.data.slots.flatMap((d) => d.times.filter((t, i) => d.fit[i] >= 2).map((t) => ({ date: d.date, times: [t] })));
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const inThreeHours = berlin.format(new Date(Date.now() + 3 * 3600 * 1000));
const day = open2.find((x) => `${x.date} ${x.times[0]}` > inThreeHours) ?? open2[0];
ok(!!day, `companion profile has open slots (${day?.date} ${day?.times[0]})`);

let r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 2, place: 'Museum lobby' });
ok(r.status === 403, 'booking blocked until 18+ confirmed');

await call('PATCH', '/me', T, { name: 'Mira Hoffmann', ageConfirmed: true });
r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 2, place: 'Museum lobby', boundariesAgreed: true });
ok(r.status === 403 && /Verify your ID/.test(r.data.error), 'booking blocked until ID verified');
r = await call('GET', '/me', T);
ok(r.data.idStatus === 'none', 'new customer starts unverified');
r = await call('POST', '/me/verification', T, { idPhotoId: 'ph_nope', selfiePhotoId: 'ph_nope2' });
ok(r.status === 400, 'verification needs own uploaded photos');
{
  const doc = await call('POST', '/photos', T, { kind: 'id', data: PIXEL });
  const selfie = await call('POST', '/photos', T, { kind: 'id', data: PIXEL });
  r = await call('POST', '/me/verification', T, { idPhotoId: doc.data.id, selfiePhotoId: selfie.data.id });
  ok(r.status === 200 && r.data.idStatus === 'pending', 'ID + selfie submitted for review');
  r = await call('GET', '/admin/verifications', T);
  ok(r.status === 403, 'customer cannot open ID reviews');
  const A = adminToken(customer.user.id);
  r = await call('GET', '/admin/verifications', A);
  const mine = r.data?.find((x) => x.id === customer.user.id);
  ok(!!mine?.idPhotoUrl && !!mine?.selfieUrl, 'admin sees both ID photos');
  await call('POST', `/admin/verifications/${customer.user.id}/reject`, A, { reason: 'Selfie is blurry.' });
  r = await call('GET', '/me', T);
  ok(r.data.idStatus === 'rejected' && r.data.idNote === 'Selfie is blurry.', 'rejection reason reaches the customer');
  const gone = await fetch(`${BASE}/photos/${doc.data.id}`, { headers: { Authorization: `Bearer ${A}` } });
  ok(gone.status === 404, 'ID photos deleted after the decision');
  const v = await verifyId(customer);
  ok(v.sub.status === 200 && v.dec.status === 200, 'resubmitted and approved');
  r = await call('GET', '/me', T);
  ok(r.data.idStatus === 'approved', 'customer is verified');
}
r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'coffee', date: day.date, time: day.times[0], dur: 1, place: 'Café', note: 'mail me mira@example.com' });
ok(r.status === 400 && /email/.test(r.data.error), 'contact details blocked in a booking note');
r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 2, place: '  ', boundariesAgreed: true });
ok(r.status === 400 && /meeting place/.test(r.data.error), 'a date in person needs a meeting place');
r = await call('POST', '/conversations', T, { companionId: 'demo_kai' });
ok(r.status === 403 && /once you’ve booked/.test(r.data.error), 'cannot message a companion before booking');
r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 2, place: 'Museum lobby' });
ok(r.status === 400 && /boundaries/.test(r.data.error), 'date booking requires agreeing to boundaries');

r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 2, place: 'Museum lobby', boundariesAgreed: true, note: 'First time doing this.' });
ok(r.status === 201 && r.data.status === 'pending' && r.data.pay === 'held' && r.data.total === 6600, `booking created, €66 held (got ${r.data?.total})`);
const bookingId = r.data.id;

r = await call('POST', '/bookings', T, { companionId: 'demo_kai', act: 'date', date: day.date, time: day.times[0], dur: 1, place: 'x', boundariesAgreed: true });
ok(r.status === 409, 'same slot cannot be double-booked');

const kai = await login('kai@demo.zeitmit.app');
const K = kai.token;
r = await call('GET', '/companion/bookings', K);
ok(r.data.requests.some((b) => b.id === bookingId && b.who === 'Mira Hoffmann'), 'companion sees the request');
ok(!JSON.stringify(r.data).includes('"otp"'), 'companion never sees the meet code');
{
  const req = r.data.requests.find((b) => b.id === bookingId);
  ok(req?.customer?.verified === true && typeof req.customer.since === 'number' && !JSON.stringify(req).includes('@'), 'request shows customer ID-verified badge, never the email');
}

r = await call('POST', `/companion/bookings/${bookingId}/accept`, K);
ok(r.status === 200, 'companion accepts');

r = await call('GET', '/bookings', T);
const mine = r.data.find((b) => b.id === bookingId);
ok(mine.status === 'confirmed' && /^\d{4}$/.test(mine.otp), 'customer sees confirmed booking + 4-digit meet code');

r = await call('POST', `/companion/bookings/${bookingId}/verify-code`, K, { code: mine.otp });
const soon = mine.startsAt - Date.now() / 1000 <= 7200;
ok(soon ? r.status === 200 : r.status === 409, soon ? 'meet code releases payment' : 'meet code refused until close to start time');

r = await call('GET', '/me/notifications', T);
ok(r.data.some((n) => n.title === 'Booking accepted'), 'customer got "Booking accepted" notification');

// Chat + realtime
r = await call('GET', '/conversations', T);
const conv = r.data.find((x) => x.cid === 'demo_kai');
ok(!!conv && conv.status === 'confirmed' && conv.canSend === true, 'conversation linked to booking and open');
const wsUrl = BASE.replace(/^http/, 'ws') + `/conversations/${conv.id}/ws?token=${K}`;
const ws = new WebSocket(wsUrl);
const got = new Promise((res) => {
  ws.onmessage = (e) => res(JSON.parse(e.data));
  setTimeout(() => res(null), 4000);
});
await new Promise((res) => { ws.onopen = res; setTimeout(res, 3000); });
r = await call('POST', `/conversations/${conv.id}/messages`, T, { text: 'See you at the lobby!' });
ok(r.status === 201, 'customer sends a message');
const evt = await got;
ok(evt?.type === 'message' && evt.t === 'See you at the lobby!', 'companion receives it live over WebSocket');
ws.close();
r = await call('GET', '/conversations?side=companion', K);
ok(r.data.find((x) => x.id === conv.id)?.unread === 1, 'companion unread count = 1');
r = await call('GET', `/conversations/${conv.id}/messages`, K);
ok(r.data.at(-1).t === 'See you at the lobby!' && !r.data.at(-1).me, 'message history loads');
for (const text of ['Call me on +49 151 2345678', 'anna (at) gmail (dot) com', 'add me on insta @mira.berlin']) {
  r = await call('POST', `/conversations/${conv.id}/messages`, T, { text });
  ok(r.status === 400 && /phone numbers/.test(r.data.error), `contact details blocked: “${text}”`);
}
r = await call('POST', `/conversations/${conv.id}/messages`, K, { text: 'See you 30.10.2026 at 12:30, it’s €66 for 2 hours.' });
ok(r.status === 201, 'dates, times and prices still allowed');
r = await call('PATCH', '/me', T, { bio: 'Text me: 0151 2345 678' });
ok(r.status === 400 && /phone numbers/.test(r.data.error), 'contact details blocked in a customer bio');

// Cancel + refund
const slot2 = (await call('GET', '/companions/demo_lena')).data.slots.find((d) => d.times.length);
r = await call('POST', '/bookings', T, { companionId: 'demo_lena', act: 'coffee', date: slot2.date, time: slot2.times[0], dur: 1, place: 'Café' });
const lenaBooking = r.data.id;
r = await call('POST', '/conversations', T, { companionId: 'demo_lena' });
ok(r.status === 200, 'chat opens once a paid booking exists');
const lenaConv = r.data.id;
r = await call('POST', `/bookings/${lenaBooking}/cancel`, T);
ok(r.status === 200 && r.data.refunded === 3080, 'pending request cancels with full refund (€30.80)');
r = await call('POST', `/conversations/${lenaConv}/messages`, T, { text: 'Hi again' });
ok(r.status === 403 && /ended/.test(r.data.error), 'chat ends when the booking is cancelled');
r = await call('GET', '/conversations', T);
ok(r.data.find((x) => x.id === lenaConv)?.canSend === false, 'inbox marks the closed chat');

// Safety, gifts, saved
r = await call('POST', '/safety/checkins', T, { bookingId, contactName: 'Anna', contactPhone: '+49 151 2345678', every: 30 });
ok(soon ? r.status === 404 : r.status === 201, 'safety check-in starts for confirmed booking');
if (r.status === 201) {
  const ck = r.data;
  ok(/\/t\/[a-z0-9]{12,}$/.test(ck.shareUrl ?? '') && ck.otherName === 'Kai' && ck.place === 'Museum lobby', 'check-in returns a private live link');
  const token = ck.shareUrl.split('/t/')[1];
  const page = async (lang = 'en') => (await fetch(`${BASE}/t/${token}`, { headers: { 'Accept-Language': lang } })).text();
  let html = await page();
  ok(html.includes('Safety check-in') && html.includes('Checked in, all OK') && html.includes('Museum lobby') && !html.includes('2345678'), 'live page shows status and booking, never the phone number');
  ok((await page('de')).includes('Sicherheits-Check-in'), 'live page in German for German phones');
  ok(html.includes('/en/privacy/') && (await page('de')).includes('/datenschutz/'), 'live page says why the contact sees it and links the privacy policy');
  ok((await fetch(`${BASE}/t/nottherighttoken1234`)).status === 404, 'unknown live link is 404');
  await call('POST', `/safety/checkins/${ck.id}/location`, T, { lat: 52.52, lng: 13.405 });
  html = await page();
  ok(html.includes('openstreetmap.org') && html.includes('maps.google.com/?q=52.52,13.405'), 'live page shows the shared location');
  r = await call('GET', '/safety/checkins/active', T);
  ok(r.data?.id === ck.id, 'running check-in comes back after an app restart');
  r = await call('POST', `/safety/checkins/${ck.id}/sos`, T, { lat: 52.53, lng: 13.41 });
  html = await page();
  ok(r.status === 200 && html.includes('SOS pressed') && html.includes('tel:112'), 'SOS shows on the live page with a 112 button');
  await call('POST', `/safety/checkins/${ck.id}/ok`, T);
  ok((await page()).includes('Checked in, all OK'), 'I am OK clears the SOS');
  await call('POST', `/safety/checkins/${ck.id}/end`, T);
  html = await page();
  ok(html.includes('Check-in ended') && !html.includes('openstreetmap') && !html.includes('Museum lobby'), 'ended check-in hides location and place');
  r = await call('GET', '/safety/checkins/active', T);
  ok(r.data === null, 'no running check-in after ending');
  r = await call('POST', '/safety/checkins', K, { bookingId, contactName: 'Jo', contactPhone: '0151 9876543', every: 60 });
  ok(r.status === 201 && r.data.otherName === 'Mira', 'companion can start a check-in too');
  await call('POST', `/safety/checkins/${r.data.id}/end`, K);
}
r = await call('POST', '/gifts', T, { amount: 100, to: 'Sam' });
ok(r.status === 201 && /^ZM-\d{4}-\d{4}$/.test(r.data.code), 'gift card issued');
const giftCode = r.data.code;
r = await call('POST', '/gifts/redeem', T, { code: giftCode });
ok(r.status === 400, 'sender cannot redeem own gift');
const friend = await login(`friend+${stamp}@example.com`);
await call('PATCH', '/me', friend.token, { name: 'Sam', ageConfirmed: true });
r = await call('POST', '/gifts/redeem', friend.token, { code: giftCode.toLowerCase() });
ok(r.status === 200 && r.data.credit === 10000, 'friend redeems €100 credit');
r = await call('POST', '/gifts/redeem', friend.token, { code: giftCode });
ok(r.status === 409, 'gift code works only once');
await verifyId(friend);
const slot3 = (await call('GET', '/companions/demo_noah')).data.slots.find((d) => d.times.length);
r = await call('POST', '/bookings', friend.token, { companionId: 'demo_noah', act: 'movies', date: slot3.date, time: slot3.times[0], dur: 2, place: 'Cinema' });
ok(r.status === 201 && r.data.creditUsed === 4400, 'credit applied to booking (€44)');
await call('POST', `/bookings/${r.data.id}/cancel`, friend.token);
r = await call('GET', '/me', friend.token);
ok(r.data.credit === 10000, 'cancel returns credit to account');

// Photos
r = await call('POST', '/photos', T, { kind: 'avatar', data: PIXEL });
ok(r.status === 201, 'avatar uploaded');
const pic = await fetch(BASE + r.data.url);
ok(pic.ok && pic.headers.get('content-type') === 'image/jpeg', 'avatar served publicly');
r = await call('GET', '/me', T);
ok(!!r.data.avatarUrl, 'profile has avatarUrl');
r = await call('POST', '/photos', T, { kind: 'id', data: PIXEL });
const idPhoto = r.data;
ok((await fetch(BASE + idPhoto.url)).status === 403, 'ID photo is private');

// Settings
await call('PATCH', '/me', T, { prefs: { pushMessages: false }, language: 'de' });
r = await call('GET', '/me', T);
ok(r.data.prefs.pushMessages === false && r.data.prefs.pushBookings === true && r.data.language === 'de', 'settings saved');
await call('POST', '/me/blocks', T, { targetId: 'demo_mehmet' });
r = await call('GET', '/me/blocks', T);
ok(r.data.some((x) => x.id === 'demo_mehmet' && x.name === 'Mehmet'), 'blocked list');
await call('DELETE', '/me/blocks/demo_mehmet', T);
r = await call('GET', '/me/blocks', T);
ok(r.data.length === 0, 'unblock');
await call('PUT', '/me/saved/demo_lena', T);
r = await call('GET', '/me', T);
ok(r.data.saved.includes('demo_lena') && r.data.name === 'Mira Hoffmann', 'saved companions + profile');

// Become a companion
const apply = { name: 'Mira', about: 'Designer, new-ish to Berlin. Into galleries, good coffee and long walks.', acts: ['coffee', 'culture'], langs: ['German', 'English'], levels: { German: 'Native' }, rate: 28, days: ['Sat', 'Sun'], wins: ['pm'], adult: true, rules: true, tagline: 'Galleries and good coffee' };
r = await call('POST', '/companion/apply', T, { ...apply, idPhotoId: idPhoto.id });
ok(r.status === 400 && /age/i.test(r.data.error), 'application needs an age');
r = await call('POST', '/companion/apply', T, { ...apply, idPhotoId: idPhoto.id, age: 17, gender: 'w' });
ok(r.status === 400, 'under-18 application rejected');
r = await call('POST', '/companion/apply', T, { ...apply, idPhotoId: idPhoto.id, age: 27 });
ok(r.status === 400 && /identify/.test(r.data.error), 'application needs a gender');
r = await call('POST', '/companion/apply', T, { ...apply, age: 27, gender: 'w' });
ok(r.status === 400, 'application needs an ID photo');
// Photos: a profile photo plus at least 3 more (only the applicant's own uploads count)
const upload = async (token, kind) => (await call('POST', '/photos', token, { kind, data: PIXEL })).data.id;
const face = await upload(T, 'companion');
const extra = [await upload(T, 'gallery'), await upload(T, 'gallery'), await upload(T, 'gallery')];
const full = { ...apply, idPhotoId: idPhoto.id, age: 27, gender: 'w', pronouns: 'she/her' };
r = await call('POST', '/companion/apply', T, { ...full, galleryIds: extra });
ok(r.status === 400 && /profile photo/.test(r.data.error), 'application needs a profile photo');
r = await call('POST', '/companion/apply', T, { ...full, photoId: face, galleryIds: extra.slice(0, 2) });
ok(r.status === 400 && /at least 3 more photos/.test(r.data.error), 'application needs 3 more photos');
const strangerPhoto = await upload(friend.token, 'gallery');
r = await call('POST', '/companion/apply', T, { ...full, photoId: face, galleryIds: [...extra.slice(0, 2), strangerPhoto] });
ok(r.status === 400, 'someone else’s photo doesn’t count');
r = await call('POST', '/companion/apply', T, { ...full, photoId: face, galleryIds: [...extra, extra[0]] });
ok(r.status === 201 && r.data.status === 'pending', 'companion application goes to review');
r = await call('GET', '/companion', T);
ok(r.data.galleryIds.join() === extra.join() && r.data.gallery.length === 3 && r.data.photoUrl === `/photos/${face}`, 'profile photo and 3 more photos saved (duplicates dropped)');
ok((await fetch(BASE + r.data.gallery[0])).ok, 'the extra photos are served publicly');
r = await call('GET', '/admin/companions?status=pending', adminToken(customer.user.id));
ok(r.data.find((x) => x.id === customer.user.id)?.gallery?.length === 3, 'the review queue shows them');
// Managing them later
const fourth = await upload(T, 'gallery');
r = await call('PUT', '/companion/gallery', T, { ids: [fourth, ...extra] });
ok(r.status === 200 && r.data.ids.join() === [fourth, ...extra].join(), 'a fourth photo is added (in the chosen order)');
r = await call('PUT', '/companion/gallery', T, { ids: extra });
ok(r.status === 200 && r.data.ids.length === 3, 'a photo is removed');
ok((await fetch(BASE + `/photos/${fourth}`)).status === 404, 'and deleted');
r = await call('PUT', '/companion/gallery', T, { ids: extra.slice(1) });
ok(r.status === 409 && /at least 3/.test(r.data.error), 'can’t go below 3 photos');
r = await call('PUT', '/companion/gallery', T, { ids: [...extra, strangerPhoto] });
ok(r.status === 400, 'can’t add someone else’s photo');
r = await call('PUT', '/companion/gallery', T, { ids: Array.from({ length: 7 }, (_, i) => extra[i % 3]) });
ok(r.status === 400, 'at most 6 photos');
ok((await fetch(BASE + `/photos/${strangerPhoto}`)).ok, 'the other person’s photo is untouched');
r = await call('PATCH', '/companion', T, { tagline: 'DM me @mira.berlin' });
ok(r.status === 400 && /social media/.test(r.data.error), 'contact details blocked in a companion listing');
r = await call('PATCH', '/companion', T, { tagline: 'Slow museums, fast coffee', interests: ['Art', 'Coffee'], langs: ['German'], levels: { German: 'Native' }, area: 'Neukölln' });
ok(r.status === 200, 'companion edits listing');
r = await call('GET', '/companion', T);
ok(r.data.tagline === 'Slow museums, fast coffee' && r.data.langs[0][1] === 'Native' && r.data.area === 'Neukölln', 'listing edits saved');
ok(r.data.g === 'w' && r.data.ageValue === 27 && r.data.pron === 'she/her', 'gender, age and pronouns saved');
await call('PATCH', '/companion', T, { gender: 'nb', age: 28, pronouns: '' });
r = await call('GET', '/companion', T);
ok(r.data.g === 'nb' && r.data.ageValue === 28 && !r.data.pron, 'gender, age and pronouns editable');
r = await call('GET', '/companions');
ok(!r.data.some((c) => c.id === customer.user.id), 'pending companion is not public');

// One chat thread per booking; cancelling from both sides
{
  const jonas = await login('jonas@demo.zeitmit.app');
  const J = jonas.token;
  const det = (await call('GET', '/companions/demo_jonas')).data;
  const act = det.acts.find((a) => !['date', 'plusone', 'family'].includes(a)) ?? det.acts[0];
  // Furthest ahead (more than 24 h away), an hour or more apart so two 1-hour bookings don't overlap.
  const at = (d, t) => Date.parse(`${d}T${t}:00Z`) / 60000;
  const all = det.slots.flatMap((d) => d.times.map((t) => [d.date, t]));
  const last = all[all.length - 1];
  const pairs = [all.filter(([d, t]) => at(d, t) <= at(...last) - 60).pop(), last];
  const mk = async ([date, time]) => (await call('POST', '/bookings', T, { companionId: 'demo_jonas', act, date, time, dur: 1, place: 'Café', boundariesAgreed: true })).data;
  const A = await mk(pairs[0]);
  const B = await mk(pairs[1]);
  ok(A.status === 'pending' && B.status === 'pending', 'two bookings with the same companion');
  const tA = (await call('POST', '/conversations', T, { bookingId: A.id })).data.id;
  const tB = (await call('POST', '/conversations', T, { bookingId: B.id })).data.id;
  ok(tA && tB && tA !== tB, 'each booking has its own chat thread');
  r = await call('POST', '/conversations', J, { bookingId: A.id });
  ok(r.data.id === tA, 'companion opens the same thread for that booking');

  await call('POST', `/companion/bookings/${A.id}/accept`, J);
  r = await call('POST', `/bookings/${A.id}/cancel`, T, { reason: 'Not a reason' });
  ok(r.status === 400, 'cancel needs one of the listed reasons (or none)');
  r = await call('POST', `/bookings/${A.id}/cancel`, T, { reason: 'Plans changed' });
  ok(r.status === 200 && r.data.refunded === A.total - A.fee && r.data.feeKept === A.fee && r.data.late === false && A.fee === Math.round((A.total - A.fee) * 0.1),
    `customer cancels a confirmed booking 24 h+ ahead: everything back but the service fee (€${(r.data.refunded / 100).toFixed(2)} back, €${(A.fee / 100).toFixed(2)} kept)`);
  r = await call('GET', '/me/notifications', J);
  ok(r.data.some((n) => n.title === 'Mira cancelled' && n.body.includes('Plans changed') && n.go === 'comp:calendar'), 'companion is told, with the reason');
  r = await call('GET', '/conversations', T);
  ok(r.data.find((x) => x.id === tA)?.canSend === false && r.data.find((x) => x.id === tB)?.canSend === true, 'cancelled booking’s chat ends, the other stays open');
  r = await call('GET', '/conversations?side=companion', J);
  ok(r.data.find((x) => x.id === tA)?.canSend === false, 'chat ended for the companion too');
  r = await call('POST', `/conversations/${tA}/messages`, J, { text: 'Hello?' });
  ok(r.status === 403 && /ended/.test(r.data.error), 'nobody can write in an ended thread');

  await call('POST', `/companion/bookings/${B.id}/accept`, J);
  r = await call('POST', `/companion/bookings/${B.id}/cancel`, J, { reason: 'Plans changed' });
  ok(r.status === 400, 'companion reasons are their own list');
  r = await call('POST', `/companion/bookings/${B.id}/cancel`, J, { reason: 'Feeling unwell' });
  ok(r.status === 200 && r.data.refunded === B.total - B.fee && r.data.feeKept === B.fee, 'companion cancels a confirmed booking: the customer gets everything back but the service fee');
  r = await call('POST', `/companion/bookings/${B.id}/cancel`, J);
  ok(r.status === 409, 'a booking can only be cancelled once');
  r = await call('GET', '/me/notifications', T);
  ok(r.data.some((n) => n.title === 'Jonas cancelled your booking' && n.body.includes('Feeling unwell') && n.body.includes('service fee isn’t refundable') && n.go === 'tab:cancelled'), 'customer is told, with the reason and what’s refunded');
  r = await call('GET', '/bookings', T);
  const b = r.data.find((x) => x.id === B.id);
  ok(b.status === 'cancelled' && b.pay === 'refunded' && b.cancelledBy === 'companion' && /^Cancelled by Jonas · €[\d.]+ refunded \(service fee kept\)$/.test(b.note) && b.refunded === B.total - B.fee && b.fee === B.fee,
    `booking shows who cancelled and what came back (${b.note})`);
  r = await call('GET', '/me/notifications', T);
  ok(r.data.some((n) => n.title === 'You’re verified' && n.go === 'home'), '“You’re verified” opens Discover');
}

// Admin deleting
{
  const A = adminToken(customer.user.id);
  r = await call('GET', '/admin/reviews', A);
  // Any demo review will do (each run deletes one).
  const review = r.data.find((x) => x.companion_id.startsWith('demo_'));
  if (!review) ok(false, 'no demo reviews left: reseed with npm run seed:demo:local');
  else {
    const rows = r.data.filter((x) => x.companion_id === review.companion_id).length;
    r = await call('DELETE', `/admin/reviews/${review.id}`, A);
    const after = (await call('GET', `/companions/${review.companion_id}`)).data;
    ok(r.status === 200 && after.reviews === rows - 1 && !after.reviewList.some((x) => x.t === review.text && x.created_at === review.created_at),
      `admin deletes a review, count recalculated from real reviews (${rows} → ${after.reviews})`);
  }
  r = await call('DELETE', `/admin/users/${customer.user.id}`, A);
  ok(r.status === 400, 'admin cannot delete their own account');
  r = await call('DELETE', `/admin/companions/${customer.user.id}`, A);
  ok(r.status === 200, 'admin removes a companion listing');
  r = await call('GET', '/companion', T);
  ok(r.data.status === 'rejected' && !(await call('GET', '/companions')).data.some((x) => x.id === customer.user.id), 'listing is hidden, account and history stay');
  r = await call('DELETE', `/admin/users/${friend.user.id}`, A);
  ok(r.status === 200, 'admin deletes an account');
  r = await call('GET', '/me', friend.token);
  ok(r.status === 401, 'deleted account is logged out');
  r = await call('GET', `/admin/users?q=friend+${stamp}`, A);
  ok(!r.data.some((x) => x.id === friend.user.id), 'deleted account no longer listed');
  r = await call('DELETE', `/admin/reviews/x`, T);
  ok(r.status === 403, 'non-admins cannot delete');
}

// Access control
r = await call('GET', '/admin/stats', T);
ok(r.status === 403, 'non-admin blocked from admin API');
r = await call('GET', '/bookings');
ok(r.status === 401, 'unauthenticated request rejected');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
