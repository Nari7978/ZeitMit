// Support desk: every issue that needs the team becomes a ticket (reports, "not the same person", safety feedback,
// SOS and missed check-ins, flagged chats, payments that wait, website messages, requests from the app), with a
// number, a priority and a reply deadline. The person who raised it hears back in the app; internal notes stay
// internal; actions (refund, release, warning, suspension) are written into the ticket. Runs against a LOCAL API:
//   npx wrangler dev --local --test-scheduled --var EXPO_PUSH_URL:http://localhost:8798/push
// Usage: node scripts/support.mjs [api]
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
const cron = async (hourly = false) => {
  const t = hourly ? Math.floor(Date.now() / 3600000) * 3600000 : Date.now();
  await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${t}`);
  await new Promise((r) => setTimeout(r, 1500));
};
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
const leftovers = (await call('GET', '/companion/bookings', J.token)).data;
for (const x of [...(leftovers?.requests ?? []), ...(leftovers?.upcoming ?? [])]) await call('POST', `/companion/bookings/${x.id}/cancel`, J.token, { reason: 'Something else' });
await call('PATCH', '/me', J.token, { language: 'en', pushToken: `ExponentPushToken[jonas-s-${stamp}]` });

const Admin = await login(`support-admin+${stamp}@example.com`);
sql(`UPDATE users SET role = 'admin', name = 'Team Akula' WHERE id = '${Admin.user.id}'`);
const A = adminToken(Admin.user.id);
const admin = (method, path, body) => call(method, `/admin${path}`, A, body);

const M = await login(`support+${stamp}@example.com`);
const first = `Lena${String(stamp).slice(-4)}`;
await call('PATCH', '/me', M.token, { name: `${first} Muster`, ageConfirmed: true, language: 'en', pushToken: `ExponentPushToken[lena-${stamp}]` });
sql(`UPDATE users SET id_status = 'approved' WHERE id = '${M.user.id}'`);
const toLena = (since) => pushes.filter((p) => p.to === `ExponentPushToken[lena-${stamp}]` && p.at >= since);
const X = await login(`support-x+${stamp}@example.com`);
await call('PATCH', '/me', X.token, { name: `Xenia${String(stamp).slice(-4)} Test`, ageConfirmed: true, language: 'de' });

const book = async (token, after) => {
  const startsAt = await nextFree(CID, 'meet', after);
  const r = await call('POST', '/bookings', token, { companionId: CID, act: 'walks', startsAt, minutes: 60, place: 'Tempelhofer Feld', note: '' });
  await call('POST', `/companion/bookings/${r.data?.id}/accept`, J.token);
  return r.data?.id;
};
const detail = async (id) => (await admin('GET', `/tickets/${id}`)).data;
const queue = async (qs = '') => (await admin('GET', `/tickets${qs}`)).data;

// ---------------------------------------------------------------- 1) A report from the app
console.log('\n— A report becomes a ticket, and the reporter hears back');
const t0 = Date.now();
const rep = await call('POST', '/me/reports', M.token, { targetId: J.user.id, reason: 'Harassment or hate' });
ok(rep.status === 200 && /^ZT-\d+$/.test(rep.data?.ticket ?? '') && !!rep.data?.ticketId, `the report answers with its ticket: ${rep.data?.ticket}`);
const T1 = rep.data.ticketId;
let q = await queue();
let row = q.tickets.find((x) => x.id === T1);
ok(row?.priority === 'high' && row.category === 'report' && row.status === 'new' && row.subject === 'Report: Harassment or hate', 'in the queue: high priority, a report, new');
ok(row?.requester?.name === `${first} Muster` && row.requester.role === 'Customer' && row.about === 'Jonas', `from ${row?.requester?.name} (${row?.requester?.role}) about ${row?.about}`);
ok(row?.dueAt > Date.now() / 1000 + 3.9 * 3600 && row.dueAt <= Date.now() / 1000 + 4 * 3600 + 5, 'its reply deadline is 4 hours away');
ok(q.counts.action >= 1, `the counts include it (${q.counts.action} need action)`);
let mine = (await call('GET', '/support/tickets', M.token)).data;
let m1 = mine?.find((x) => x.id === T1);
ok(m1?.status === 'received' && m1.unread === true && m1.replyBy === row.dueAt && m1.number === rep.data.ticket, 'the reporter sees it under Help & support: received, unread, with the reply time');
ok(/^Thanks for telling us\. Your report is ZT-\d+\. Our safety team replies within 4 hours\. Unsafe right now\? Call 110\.$/.test(m1?.last?.body ?? ''), 'the automatic first reply');
const n1 = (await notes(M.token)).find((n) => n.go === `support:${T1}`);
ok(n1?.title === 'We got your report', 'a notification that opens it');
ok(toLena(t0).some((p) => p.title === 'We got your report'), 'and a push');
let view = (await call('GET', `/support/tickets/${T1}`, M.token)).data;
ok(view?.events?.length === 1 && view.events[0].kind === 'auto' && !view.events.some((e) => e.kind === 'system'), 'they see the automatic reply, not the team’s system lines');
ok((await call('GET', '/support/tickets', M.token)).data.find((x) => x.id === T1)?.unread === false, 'opened: no longer unread');
ok((await call('GET', `/support/tickets/${T1}`, X.token)).status === 404, 'nobody else can open it');
ok((await call('GET', '/admin/tickets', M.token)).status === 403, 'the queue is for admins only');

// ---------------------------------------------------------------- 2) Notes, replies, answers
console.log('\n— Internal notes stay internal; replies reach the app');
await admin('POST', `/tickets/${T1}/note`, { body: 'Jonas has no earlier reports. Asking Lena for details.' });
let d1 = await detail(T1);
ok(d1.status === 'open' && d1.events.some((e) => e.kind === 'note' && !e.public && e.author === 'Team Akula'), 'a note: the ticket is open now, the note is the team’s');
ok(!(await call('GET', `/support/tickets/${T1}`, M.token)).data.events.some((e) => /earlier reports/.test(e.body)), 'the reporter doesn’t see the note');
ok(d1.requester?.lang === 'en' && d1.replies.length >= 5 && d1.replies.every((r) => r.en && r.de && r.title), 'saved replies come in English and German, with the requester’s language');
ok(d1.about?.name === 'Jonas' && d1.about.companion === true && d1.about.reports60 >= 1, `who it’s about: ${d1.about?.name}, ${d1.about?.reports60} report(s) in 60 days`);
const t2 = Date.now();
const rp = await admin('POST', `/tickets/${T1}/reply`, { body: 'Hi Lena, could you tell us what was said, and when?' });
ok(rp.status === 200, 'the team replies');
d1 = await detail(T1);
ok(d1.status === 'waiting' && d1.dueAt === null, 'now waiting on the customer: the clock stops');
view = (await call('GET', `/support/tickets/${T1}`, M.token)).data;
ok(view.status === 'answered' && view.events.at(-1).kind === 'reply' && view.events.at(-1).body.startsWith('Hi Lena'), 'the reporter sees the reply: answered');
ok((await notes(M.token)).some((n) => n.go === `support:${T1}` && n.title === 'ZeitMit replied to your request'), 'with a notification');
ok(toLena(t2).some((p) => p.title === 'ZeitMit replied to your request' && p.data?.go === `support:${T1}`), 'and a push that opens it');
const ans = await call('POST', `/support/tickets/${T1}/messages`, M.token, { body: 'He insulted me in the chat yesterday evening.' });
ok(ans.status === 201, 'the reporter answers');
d1 = await detail(T1);
ok(d1.status === 'open' && d1.dueAt > Date.now() / 1000 + 3.9 * 3600 && d1.events.at(-1).kind === 'message', 'open again, with a fresh 4 hours to answer');
ok((await call('POST', `/support/tickets/${T1}/messages`, M.token, { body: '' })).status === 400, 'an empty message is refused');

console.log('\n— Resolving, "Did this solve it?", and closing without a reply');
await admin('POST', `/tickets/${T1}/reply`, { body: 'Thanks, we’ve warned him.', resolve: true });
d1 = await detail(T1);
ok(d1.status === 'resolved' && !!d1.resolvedAt, 'send and resolve');
ok(one(`SELECT status FROM reports WHERE id = (SELECT source_ref FROM tickets WHERE id = '${T1}')`).status === 'resolved', 'the report it came from is resolved too');
view = (await call('GET', `/support/tickets/${T1}`, M.token)).data;
ok(view.status === 'resolved' && view.canReply === true, 'resolved for the reporter (they can still answer for 30 days)');
ok((await call('POST', `/support/tickets/${T1}/rating`, M.token, { solved: false })).status === 200, '“Did this solve it?” no');
d1 = await detail(T1);
ok(d1.status === 'open' && d1.rating === 0 && d1.events.some((e) => e.kind === 'auto' && /opened your request again/.test(e.body)), 'it opens again, and they’re told');
const autosBefore = d1.events.filter((e) => e.kind === 'auto').length;
await admin('PATCH', `/tickets/${T1}`, { status: 'resolved' });
d1 = await detail(T1);
ok(d1.status === 'resolved' && d1.events.filter((e) => e.kind === 'auto').length === autosBefore, 'closed again: no extra closing message (the team had written already)');
ok((await call('POST', `/support/tickets/${T1}/rating`, M.token, { solved: true })).status === 200 && (await detail(T1)).rating === 1, 'yes: it’s stored');

// ---------------------------------------------------------------- 3) Requests from the app
console.log('\n— Help & support: a new request from the app');
ok((await call('POST', '/support/tickets', X.token, { message: 'Hello there, I need help.' })).status === 400, 'without a topic: refused');
ok((await call('POST', '/support/tickets', X.token, { category: 'other', message: 'Hi' })).status === 400, 'too short: refused');
const longFirst = 'My question is about how the gift vouchers work when I want to give one to a friend for her birthday next month';
const req = await call('POST', '/support/tickets', X.token, { category: 'other', message: `${longFirst}\nThanks!` });
ok(req.status === 201 && /^ZT-\d+$/.test(req.data?.number ?? ''), `a request: ${req.data?.number}`);
const T2 = req.data.id;
let d2 = await detail(T2);
ok(d2.priority === 'normal' && d2.category === 'other' && d2.subject.length <= 80 && d2.subject.endsWith('…'), `normal priority, the first line as subject: “${d2.subject}”`);
ok(d2.events.some((e) => e.kind === 'message' && e.body.includes('Thanks!')) && d2.events.some((e) => e.kind === 'auto' && /We reply within a day\.$/.test(e.body)), 'their message and the automatic reply (within a day)');
ok(d2.requester?.lang === 'de', 'the team sees they use the app in German');
await admin('PATCH', `/tickets/${T2}`, { status: 'resolved' });
const xv = (await call('GET', `/support/tickets/${T2}`, X.token)).data;
ok(xv.events.at(-1).kind === 'auto' && /closed your request/.test(xv.events.at(-1).body), 'closed without a reply: they get a closing message');
ok((await notes(X.token)).some((n) => n.go === `support:${T2}` && n.title === 'Your request is closed'), 'with a notification');

const bk1 = await book(M.token, 0);
const safetyReq = await call('POST', '/support/tickets', M.token, { category: 'safety', bookingId: bk1, message: 'The companion asked me to meet at his flat instead.' });
const T3 = safetyReq.data?.id;
const d3 = await detail(T3);
ok(d3.priority === 'high' && d3.category === 'safety' && d3.about?.name === 'Jonas' && d3.booking?.id === bk1, 'safety with a booking: high priority, about the other person, linked to the booking');
ok((await call('POST', '/support/tickets', M.token, { category: 'payment', bookingId: 'bk_nope', message: 'Where is my refund for this?' })).status === 400, 'someone else’s (or no) booking: refused');
const Z = await login(`support-z+${stamp}@example.com`);
for (let i = 0; i < 10; i++) await call('POST', '/support/tickets', Z.token, { category: 'account', message: `Question number ${i + 1} about my account` });
ok((await call('POST', '/support/tickets', Z.token, { category: 'account', message: 'Question number 11 about my account' })).status === 429, 'the 11th request in a day: please wait');
sql(`DELETE FROM tickets WHERE requester_id = '${Z.user.id}'`);

// ---------------------------------------------------------------- 4) "Not the same person", feedback, SOS, check-ins
console.log('\n— At meet-ups: "not the same person", feedback, SOS and missed check-ins');
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${bk1}'`);
const nsp = await call('POST', `/bookings/${bk1}/not-same-person`, M.token);
ok(nsp.status === 200, '“Not the same person” from the customer');
let t4 = q.tickets && one(`SELECT id, priority, category, booking_id, source FROM tickets WHERE source = 'not-same-person' AND booking_id = '${bk1}'`);
ok(t4?.priority === 'high' && t4.category === 'report' && t4.booking_id === bk1, 'a high-priority report linked to the booking');
await call('POST', `/bookings/${bk1}/not-same-person`, M.token);
ok(one(`SELECT COUNT(*) AS n FROM tickets WHERE source = 'not-same-person' AND booking_id = '${bk1}'`).n === 1, 'twice: still one ticket');

const ckr = await call('POST', '/safety/checkins', M.token, { bookingId: bk1, contactName: 'Mama', contactPhone: '+49 30 1234567', every: 30 });
ok(ckr.status === 201, 'a safety check-in for the meet-up');
const ckId = one(`SELECT id FROM checkins WHERE user_id = '${M.user.id}' AND status = 'active'`).id;
sql(`UPDATE checkins SET next_due = unixepoch() - 700 WHERE id = '${ckId}'`);
await cron();
let tc = one(`SELECT id, priority, subject FROM tickets WHERE source = 'checkin' AND source_ref = '${ckId}'`);
ok(tc?.priority === 'high' && tc.subject === 'Missed check-in during a meet-up', 'a missed check-in: a high-priority safety ticket');
const t5 = Date.now();
ok((await call('POST', `/safety/checkins/${ckId}/sos`, M.token, { lat: 52.48, lng: 13.4 })).status === 200, 'then SOS');
tc = one(`SELECT id, priority, status FROM tickets WHERE source = 'checkin' AND source_ref = '${ckId}'`);
ok(tc.priority === 'urgent' && one(`SELECT COUNT(*) AS n FROM tickets WHERE source = 'checkin' AND source_ref = '${ckId}'`).n === 1, 'the same ticket, now urgent');
const dc = await detail(tc.id);
ok(dc.context?.kind === 'checkin' && dc.context.contactName === 'Mama' && dc.context.status === 'sos' && typeof dc.context.lat === 'number', 'the team sees the trusted contact, the SOS and the last location');
ok(dc.dueAt <= Date.now() / 1000 + 3605, 'an hour to act');
ok(toLena(t5).some((p) => p.body === 'We got your alert, and our team is looking at it now. In danger? Call 112 (or 110 for the police).'), 'the person gets the urgent automatic reply');
ok((await queue('?view=urgent')).tickets.some((x) => x.id === tc.id), 'it’s in the Urgent view');
ok(((await admin('GET', '/live')).data?.sos ?? []).some((k) => k.id === ckId && k.ticket_id === tc.id), 'Live now links the SOS to its ticket');
ok((await call('GET', '/support/tickets', M.token)).data.find((x) => x.id === tc.id)?.source === 'checkin', 'the app knows where it came from (to translate its subject)');

// A completed meet-up with feedback
const bk2 = await book(M.token, 86400);
sql(`UPDATE bookings SET starts_at = unixepoch() + 600 WHERE id = '${bk2}'`);
const code2 = (await call('GET', '/bookings', M.token)).data.find((x) => x.id === bk2)?.otp;
await call('POST', `/companion/bookings/${bk2}/verify-code`, J.token, { code: code2 });
sql(`UPDATE bookings SET starts_at = unixepoch() - 4200 WHERE id = '${bk2}'`);
const fbr = await call('POST', `/bookings/${bk2}/feedback`, M.token, { safe: 'no', stars: 1, tags: ['Crossed boundaries'], note: 'He tried to hold my hand though I said no.' });
ok(fbr.status === 201, 'feedback: didn’t feel safe');
const tf = one(`SELECT id, priority, category, subject FROM tickets WHERE source = 'feedback' AND booking_id = '${bk2}'`);
ok(tf?.priority === 'high' && tf.category === 'feedback' && tf.subject === 'Didn’t feel safe at a meet-up', 'a high-priority feedback ticket');
const df = await detail(tf.id);
ok(df.events.some((e) => e.kind === 'message' && /hold my hand/.test(e.body)) && df.events.some((e) => e.kind === 'auto'), 'their note is the first message, and they get the automatic reply');
ok(df.context?.kind === 'feedback' && df.context.stars === 1 && df.context.tags.includes('Crossed boundaries'), 'the team sees the answer');
const fbOk = await call('POST', `/bookings/${bk2}/feedback`, J.token, { safe: 'yes', stars: 5, tags: ['Friendly'], note: '' });
ok(fbOk.status === 201 && one(`SELECT COUNT(*) AS n FROM tickets WHERE source = 'feedback' AND booking_id = '${bk2}'`).n === 1, 'a happy answer opens no ticket');

// ---------------------------------------------------------------- 5) Flagged chats, payments, the website
console.log('\n— Flagged chats, payments that wait, and website messages');
const bk3 = await book(M.token, 2 * 86400);
const cv = (await call('GET', '/conversations', M.token)).data.find((x) => x.bookingId === bk3) ?? (await call('GET', '/conversations', M.token)).data[0];
const msg = await call('POST', `/conversations/${cv.id}/messages`, M.token, { text: 'Can I pay you with PayPal instead?' });
ok(msg.status === 201, 'a message mentioning PayPal is sent (and flagged)');
await new Promise((r) => setTimeout(r, 800));
const tch = one(`SELECT id, status, about_id FROM tickets WHERE source = 'flagged-chat' AND source_ref = '${cv.id}'`);
ok(tch?.about_id === M.user.id, 'a ticket about the sender');
await call('POST', `/conversations/${cv.id}/messages`, M.token, { text: 'Or cash app?' });
await new Promise((r) => setTimeout(r, 800));
ok(one(`SELECT COUNT(*) AS n FROM tickets WHERE source = 'flagged-chat' AND source_ref = '${cv.id}'`).n === 1, 'another flagged message: the same ticket');
const dch = await detail(tch.id);
ok(dch.context?.kind === 'chat' && dch.context.messages.length >= 2 && dch.canReply === false, 'it shows the flagged messages; nobody to reply to (opened by the system)');
ok((await admin('POST', `/tickets/${tch.id}/reply`, { body: 'Hello' })).status === 409, 'a reply is refused there');

sql(`UPDATE bookings SET starts_at = unixepoch() - 20 * 3600 WHERE id = '${bk3}'`);
await cron(true);
const tp = one(`SELECT id, category, priority FROM tickets WHERE source = 'payment-held' AND source_ref = '${bk3}'`);
ok(tp?.category === 'payment' && tp.priority === 'normal', 'a meet-up 19 hours ago without the meet code: a payment ticket');
const rel = await admin('POST', `/tickets/${tp.id}/action`, { action: 'release' });
ok(rel.status === 200 && /^Released €\d/.test(rel.data?.done ?? ''), `release from the ticket: ${rel.data?.done}`);
ok(one(`SELECT status, pay_status FROM bookings WHERE id = '${bk3}'`).pay_status === 'released', 'the booking is paid out to the companion');
ok((await detail(tp.id)).events.some((e) => e.kind === 'action' && e.body === rel.data.done), 'written into the ticket');

const ref = await admin('POST', `/tickets/${T3}/action`, { action: 'refund' });
ok(ref.status === 200 && /^Refunded €\d/.test(ref.data?.done ?? ''), `refund from the safety ticket: ${ref.data?.done}`);
ok((await admin('POST', `/tickets/${T2}/action`, { action: 'refund' })).status === 409, 'a ticket without a booking can’t refund');

const site = await call('POST', '/site/contact', null, { name: 'Anna Web', email: `anna+${stamp}@example.com`, topic: 'customers', message: 'How do I become a companion?', consent: true, lang: 'en' });
ok(site.status === 200, 'the website’s contact form');
const tw = one(`SELECT id, priority, category, requester_email FROM tickets WHERE source = 'website' AND requester_email = 'anna+${stamp}@example.com'`);
ok(tw?.priority === 'low' && tw.category === 'website', 'a low-priority website ticket');
const wr = await admin('POST', `/tickets/${tw.id}/reply`, { body: 'Hi Anna, download the app and tap Become a companion.', resolve: true });
ok(wr.status === 200 && (await detail(tw.id)).status === 'resolved', 'answered (by email) and resolved');
ok(one(`SELECT status FROM site_messages WHERE id = (SELECT source_ref FROM tickets WHERE id = '${tw.id}')`).status === 'done', 'the website message is marked done too');
await call('POST', '/site/contact', null, { name: 'Ben Web', email: `ben+${stamp}@example.com`, topic: 'press', message: 'Can we interview you?', consent: true, lang: 'de' });
const tw2 = one(`SELECT id, source_ref FROM tickets WHERE source = 'website' AND requester_email = 'ben+${stamp}@example.com'`);
ok((await admin('POST', `/site/${tw2.source_ref}/done`)).status === 200 && (await detail(tw2.id)).status === 'resolved', '“Mark done” on the Website page resolves its ticket');
ok((await admin('DELETE', `/site/${tw2.source_ref}`)).status === 200 && !one(`SELECT id FROM tickets WHERE id = '${tw2.id}'`), 'deleting the message deletes its ticket');

// ---------------------------------------------------------------- 6) Actions on people, the queue, the team's own tickets
console.log('\n— Warnings, suspensions, the queue and tickets the team opens');
const t6 = Date.now();
const warn = await admin('POST', `/tickets/${T3}/action`, { action: 'warn' });
ok(warn.status === 200 && warn.data?.done === 'Warning sent to Jonas.', `a warning: ${warn.data?.done}`);
ok((await notes(J.token)).some((n) => n.title === 'A warning from ZeitMit'), 'Jonas gets it in the app');
ok(pushes.some((p) => p.to === `ExponentPushToken[jonas-s-${stamp}]` && p.at >= t6 && p.title === 'A warning from ZeitMit'), 'and as a push');
ok((await admin('POST', `/tickets/${T3}/action`, { action: 'suspend', userId: X.user.id })).status === 400, 'only people who are part of the ticket');
const sus = await admin('POST', `/tickets/${tch.id}/action`, { action: 'suspend' });
ok(sus.status === 200 && one(`SELECT suspended FROM users WHERE id = '${M.user.id}'`).suspended === 1, `suspension from the flagged-chat ticket: ${sus.data?.done}`);
await admin('POST', `/users/${M.user.id}/suspend`, { suspended: false });

const byNo = await queue(`?view=all&q=${encodeURIComponent(rep.data.ticket)}`);
ok(byNo.tickets.length === 1 && byNo.tickets[0].id === T1, 'search by ticket number');
const byMail = await queue(`?view=all&q=${encodeURIComponent(`support-x+${stamp}`)}`);
ok(byMail.tickets.some((x) => x.id === T2), 'search by email');
ok((await queue('?view=all&category=website')).tickets.every((x) => x.category === 'website'), 'filter by type');
ok((await queue('?view=waiting')).tickets.every((x) => x.status === 'waiting') && (await queue('?view=resolved')).tickets.every((x) => x.status === 'resolved'), 'the views');
const urg = (await queue()).tickets;
ok(urg.findIndex((x) => x.priority === 'urgent') <= urg.findIndex((x) => x.priority === 'normal') || !urg.some((x) => x.priority === 'normal'), 'most urgent first');
ok((await admin('PATCH', `/tickets/${T3}`, { priority: 'urgent' })).status === 200 && (await detail(T3)).events.some((e) => e.body === 'Priority: High → Urgent'), 'priority changes are written down');
const stats = (await admin('GET', '/stats')).data;
ok(typeof stats.openTickets === 'number' && stats.urgentTickets >= 1, `stats: ${stats.openTickets} open, ${stats.urgentTickets} urgent`);

const own = await admin('POST', '/tickets', { subject: 'Called about a refund', category: 'payment', priority: 'normal', email: `support+${stamp}@example.com`, note: 'Lena called at 10:15.' });
ok(own.status === 201 && (await detail(own.data.id)).requester?.id === M.user.id, 'the team opens a ticket for a member by email');
await admin('POST', `/tickets/${own.data.id}/reply`, { body: 'Hi Lena, as promised on the phone: your refund is on its way.' });
ok((await call('GET', '/support/tickets', M.token)).data.some((x) => x.id === own.data.id && x.status === 'answered'), 'and Lena sees the answer in the app');

// ---------------------------------------------------------------- 7) Before the support desk; deleting an account
console.log('\n— Older reports get tickets quietly; deleting an account removes the requests it sent');
const oldRep = `rep_old_${stamp}`;
sql(`INSERT INTO reports (id, reporter_id, target_id, reason, status) VALUES ('${oldRep}', '${X.user.id}', '${J.user.id}', 'Something else', 'open')`);
const notesBefore = (await notes(X.token)).length;
await queue();
const tb = one(`SELECT id, priority FROM tickets WHERE source = 'report' AND source_ref = '${oldRep}'`);
ok(tb?.priority === 'normal', 'an open report from before gets a ticket when the queue opens');
ok((await notes(X.token)).length === notesBefore, 'without notifying anyone');
const aboutX = (await call('POST', '/me/reports', M.token, { targetId: X.user.id, reason: 'Something else' })).data?.ticketId;
const del = await admin('DELETE', `/users/${X.user.id}`);
ok(del.status === 200, 'the team deletes an account');
ok(one(`SELECT COUNT(*) AS n FROM tickets WHERE id IN ('${T2}', '${tb.id}')`).n === 0 && one(`SELECT COUNT(*) AS n FROM ticket_events WHERE ticket_id = '${T2}'`).n === 0, 'the requests they sent go with it');
const left = one(`SELECT about_id, requester_id FROM tickets WHERE id = '${aboutX}'`);
ok(left?.about_id === null && left.requester_id === M.user.id, 'a ticket about them stays with the person who raised it');

// Tidy up
for (const id of [bk1]) await call('POST', `/companion/bookings/${id}/cancel`, J.token, { reason: 'Something else' });
sql(`UPDATE checkins SET status = 'ended' WHERE user_id = '${M.user.id}'`);
await call('PATCH', '/me', J.token, { pushToken: null });
await call('PATCH', '/me', M.token, { pushToken: null });
mock.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll support desk checks passed');
process.exit(failures ? 1 : 0);
