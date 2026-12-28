// The admin panel's person page and the ID check record: approving needs the document type and all four ticks, each
// decision is stored (who, when, document, what was ticked) while the photos are deleted, and the person page shows
// a customer's or companion's profile, listing, money, record, bookings, safety and tickets. Warnings are counted.
// Runs against a LOCAL API (as for video.mjs). Usage: node scripts/person.mjs [api]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
const PIXEL = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const ALL = ['genuine', 'adult', 'name', 'face'];
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures++; };

const call = async (method, path, token, body) => {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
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
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const one = (q) => all(q)[0];
const upload = async (token, kind) => (await call('POST', '/photos', token, { kind, data: PIXEL, mime: 'image/jpeg' })).data?.id;

const stamp = Date.now();
const Adm = await login(`person-admin+${stamp}@example.com`);
sql(`UPDATE users SET role = 'admin', name = 'Team Akula' WHERE id = '${Adm.user.id}'`);
const A = adminToken(Adm.user.id);
const admin = (method, path, body) => call(method, `/admin${path}`, A, body);

// ---------------------------------------------------------------- 1) A customer's ID check
console.log('\n— A customer’s ID check: the profile to compare, the checklist, the record');
const C = await login(`person+${stamp}@example.com`);
const cName = `Mia${String(stamp).slice(-4)} Person`;
await call('PATCH', '/me', C.token, {
  name: cName, ageConfirmed: true, language: 'de', bio: 'New in Berlin and looking for company for museums and long walks.', gender: 'w', age: 24,
  languages: ['German', 'English'], interests: ['Art', 'Coffee'], prefs: { discoveryPref: 'any', discoveryMaxRate: 40 },
});
const doc = await upload(C.token, 'id');
const face = await upload(C.token, 'face');
ok((await call('POST', '/me/verification', C.token, { idPhotoId: doc, selfiePhotoId: face })).status === 200, 'she sends her ID and a selfie');
let pending = (await admin('GET', '/verifications')).data.find((x) => x.id === C.user.id);
ok(pending?.age === 24 && pending.gender === 'w' && pending.bookings === 0 && pending.check === null && !!pending.idPhotoUrl, 'the waiting check shows her profile to compare (age, gender, bookings)');
let r = await admin('POST', `/verifications/${C.user.id}/approve`);
ok(r.status === 400 && r.data?.error === 'Choose which document it is.', 'approving without the document type: refused');
r = await admin('POST', `/verifications/${C.user.id}/approve`, { docType: 'id-card', confirmed: ['genuine', 'adult', 'name'] });
ok(r.status === 400 && r.data?.error === 'Tick all four checks before approving.', 'with three of the four ticks: refused');
ok(one(`SELECT id_status FROM users WHERE id = '${C.user.id}'`).id_status === 'pending', 'nothing changed');
r = await admin('POST', `/verifications/${C.user.id}/approve`, { docType: 'id-card', confirmed: [...ALL, 'made-up'] });
ok(r.status === 200, 'with the document type and all four ticks: approved');
const rec = one(`SELECT kind, decision, doc_type, confirmed, checked_by, reason FROM id_checks WHERE user_id = '${C.user.id}'`);
ok(rec?.kind === 'customer' && rec.decision === 'approved' && rec.doc_type === 'id-card' && rec.checked_by === Adm.user.id && rec.reason === null, 'the record: who, what, which document');
ok(JSON.stringify(JSON.parse(rec?.confirmed ?? '[]')) === JSON.stringify(ALL), 'and exactly the four ticks (nothing made up)');
ok(one(`SELECT COUNT(*) AS n FROM photos WHERE id = '${doc}'`).n === 0 && one(`SELECT verified_photo_id FROM users WHERE id = '${C.user.id}'`).verified_photo_id === face,
  'the ID photo is deleted; the selfie stays as her verified photo');
const approved = (await admin('GET', '/verifications?status=approved')).data.find((x) => x.id === C.user.id);
ok(approved?.check?.by === 'Team Akula' && approved.check.document === 'ID card' && approved.check.confirmedText === 'genuine · 18+ · name matches · face matches',
  `the Approved tab shows the record: “${approved?.check?.document} · ${approved?.check?.confirmedText} · by ${approved?.check?.by}”`);

console.log('\n— Her person page');
let p = (await admin('GET', `/users/${C.user.id}`)).data;
ok(p?.name === cName && p.email === `person+${stamp}@example.com` && p.lang === 'de' && p.suspended === false && p.admin === false, 'who she is');
ok(p?.profile?.bio.startsWith('New in Berlin') && p.profile.gender === 'w' && p.profile.age === 24 && p.profile.ageConfirmed
  && p.profile.languages.join() === 'German,English' && p.profile.interests.join() === 'Art,Coffee', 'what she wrote in her profile');
ok(p?.profile?.lookingFor?.maxRate === 40 && !('gender' in p.profile.lookingFor), 'her price limit, and not whom she wants to meet (that stays on her phone)');
ok(p?.idStatus === 'approved' && p.verifiedPhotoUrl === `/photos/${face}` && p.idChecks.length === 1 && p.idChecks[0].decision === 'approved' && p.idChecks[0].by === 'Team Akula',
  'the ID check record and her verified photo');
ok(p?.companion === null && p.bookings.asCustomer === 0 && p.bookings.recent.length === 0 && p.tickets.length === 0 && p.warnings === 0, 'no listing, bookings, tickets or warnings yet');
ok((await call('GET', `/admin/users/${C.user.id}`, C.token)).status === 403, 'only admins can open it');
ok((await admin('GET', '/users/u_nobody')).status === 404, 'an unknown person: not found');
// The panel fetches private photos with the session in the header (never in the URL).
const vf = await fetch(`${BASE}/photos/${face}`, { headers: { Authorization: `Bearer ${A}` } });
ok(vf.status === 200, 'the panel can show her verified photo');

console.log('\n— A rejected check is recorded too');
const R = await login(`person-r+${stamp}@example.com`);
await call('PATCH', '/me', R.token, { name: 'Rejected Test', ageConfirmed: true });
await call('POST', '/me/verification', R.token, { idPhotoId: await upload(R.token, 'id'), selfiePhotoId: await upload(R.token, 'face') });
r = await admin('POST', `/verifications/${R.user.id}/reject`, { reason: 'The name on the ID doesn’t match the account.', confirmed: ['genuine', 'adult', 'face'], docType: 'passport' });
ok(r.status === 200, 'rejected (no need to tick everything)');
p = (await admin('GET', `/users/${R.user.id}`)).data;
ok(p?.idChecks[0]?.decision === 'rejected' && p.idChecks[0].reason === 'The name on the ID doesn’t match the account.' && p.idChecks[0].document === 'Passport'
  && p.idChecks[0].confirmedText === 'genuine · 18+ · face matches', 'with what she was told and what was checked');
ok((await admin('GET', '/verifications?status=rejected')).data.find((x) => x.id === R.user.id)?.check?.decision === 'rejected', 'and in the Rejected tab');

// ---------------------------------------------------------------- 2) A companion application
console.log('\n— A companion application: the checklist, the record, the listing on the person page');
const K = await login(`person-k+${stamp}@example.com`);
const kName = `Kai${String(stamp).slice(-4)}`;
await call('PATCH', '/me', K.token, { name: `${kName} Richter`, ageConfirmed: true });
r = await call('POST', '/companion/apply', K.token, {
  name: kName, age: 31, gender: 'm', about: 'Photographer who knows every second-hand bookshop and canal-side café in Kreuzberg, happy to walk and talk film.',
  tagline: 'Berlin’s quiet corners', acts: ['coffee', 'walks'], langs: ['German', 'English'], rate: 28, days: ['Mon', 'Sat'], wins: ['pm'],
  adult: true, rules: true, idPhotoId: await upload(K.token, 'id'), photoId: await upload(K.token, 'companion'),
  galleryIds: [await upload(K.token, 'gallery'), await upload(K.token, 'gallery'), await upload(K.token, 'gallery')],
});
ok(r.status === 201, 'Kai applies');
ok((await admin('GET', '/companions')).data.find((x) => x.id === K.user.id)?.check === null, 'waiting: no record yet');
r = await admin('POST', `/companions/${K.user.id}/approve`, { docType: 'passport' });
ok(r.status === 400 && r.data?.error === 'Tick all four checks before approving.', 'approving without the ticks: refused');
ok(one(`SELECT status FROM companions WHERE user_id = '${K.user.id}'`).status === 'pending', 'still waiting');
r = await admin('POST', `/companions/${K.user.id}/approve`, { docType: 'passport', confirmed: ALL });
ok(r.status === 200 && one(`SELECT status FROM companions WHERE user_id = '${K.user.id}'`).status === 'approved', 'approved with the checklist');
const kc = (await admin('GET', '/companions?status=approved')).data.find((x) => x.id === K.user.id)?.check;
ok(kc?.kind === 'companion' && kc.document === 'Passport' && kc.by === 'Team Akula', 'the Approved tab shows the record');
p = (await admin('GET', `/users/${K.user.id}`)).data;
ok(p?.companion?.name === kName && p.companion.tagline === 'Berlin’s quiet corners' && p.companion.rate === 28 && p.companion.acts.join() === 'coffee,walks'
  && p.companion.gallery.length === 3 && p.companion.ageValue === 31, 'his listing: name, tagline, rate, activities, all photos');
ok(p?.companion?.money?.available === 0 && p.companion.money.earned === 0 && p.companion.payoutAccount === null, 'his money (nothing yet) and no payout account');
ok(p?.idChecks[0]?.kind === 'companion' && p.idStatus === 'approved', 'his ID check record (approved companions can book too)');

console.log('\n— Warnings are counted, from the person page and from tickets');
r = await admin('POST', `/users/${K.user.id}/warn`);
ok(r.status === 200 && r.data?.done === `Warning sent to ${kName}.`, `from the person page: “${r.data?.done}”`);
const kn = (await call('GET', '/me/notifications', K.token)).data ?? [];
ok(kn.some((n) => n.title === 'A warning from ZeitMit'), 'he gets it in the app');
ok((await admin('POST', `/users/${Adm.user.id}/warn`)).status === 400, 'not an admin');
const rep = await call('POST', '/me/reports', C.token, { targetId: K.user.id, reason: 'Harassment or hate' });
r = await admin('POST', `/tickets/${rep.data.ticketId}/action`, { action: 'warn' });
ok(r.status === 200, 'and from the ticket about him');
p = (await admin('GET', `/users/${K.user.id}`)).data;
ok(p?.warnings === 2 && p.warnedAt > Date.now() / 1000 - 120, 'his page counts both warnings');
ok(p?.safety?.reports60 === 1 && p.safety.reportsTotal === 1 && p.tickets.some((t) => t.id === rep.data.ticketId && t.role === 'about'), 'the report about him and its ticket');
const cp = (await admin('GET', `/users/${C.user.id}`)).data;
ok(cp?.safety?.reportsSent === 1 && cp.tickets.some((t) => t.id === rep.data.ticketId && t.role === 'raised'), 'on her page: the report she sent, her ticket');

console.log('\n— A companion with bookings');
const jonas = (await admin('GET', '/users/demo_jonas')).data;
ok(jonas?.companion?.status === 'approved' && jonas.bookings.asCompanion > 0 && jonas.bookings.recent.length > 0 && jonas.bookings.recent.every((b) => b.role === 'companion' && b.other.name && b.when),
  `Jonas: ${jonas?.bookings?.asCompanion} paid bookings, the latest with customer, time and status`);
ok(typeof jonas?.companion?.money?.earned === 'number' && typeof jonas.safety.respect !== 'undefined', 'his earnings and how customers felt with him');

console.log('\n— Deleting an account deletes its records');
r = await admin('DELETE', `/users/${K.user.id}?force=1`);
ok(r.status === 200 && one(`SELECT COUNT(*) AS n FROM id_checks WHERE user_id = '${K.user.id}'`).n === 0, 'Kai’s account and its ID check record are gone');
await admin('DELETE', `/users/${R.user.id}?force=1`);
await admin('DELETE', `/users/${C.user.id}?force=1`);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll person page checks passed');
process.exit(failures ? 1 : 0);
