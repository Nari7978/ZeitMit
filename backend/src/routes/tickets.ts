// Support desk routes (lib/tickets.ts has the rules): `support` for people in the app (their own requests: list,
// open one, write, say whether it was solved) and `ticketsAdmin` for the team (the queue, a ticket with everything
// around it, replies, notes, status, and the actions: refund, release, warning, suspension).
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { ACT_LABEL, type ActId } from '../types';
import { alertAdmins, notify } from '../lib/notify';
import {
  addEvent, backfillTickets, CATEGORIES, endOfToday, loadTicket, openTicket, PRIORITIES, PRIORITY_LABEL, REOPEN_S, REOPENED_TEXT, REPLY_S,
  replyToRequester, SAVED_REPLIES, setStatus, STATUSES, ticketNo, WARNING, type Category, type Priority, type Status, type TicketRow,
} from '../lib/tickets';
import { berlinWhen, euros, fail, now, parseJson } from '../lib/util';
import { releaseBySupport } from './bookings';
import { refundBySupport } from './admin';

export const support = new Hono<AppEnv>();
export const ticketsAdmin = new Hono<AppEnv>();

// ---------------- In the app: my requests ----------------

/** What people can choose when they write to us from the app. Safety is answered within 4 hours. */
const APP_CATEGORIES: Category[] = ['safety', 'payment', 'account', 'other'];

/** The requester's view of the status. */
const shownStatus = (s: Status) => (s === 'new' ? 'received' : s === 'open' ? 'in-review' : s === 'waiting' ? 'answered' : 'resolved');

support.get('/tickets', async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT t.id, t.number, t.category, t.status, t.subject, t.source, t.due_at, t.created_at, t.updated_at, t.last_public_at, t.seen_at, t.rating,
       (SELECT e.body FROM ticket_events e WHERE e.ticket_id = t.id AND e.public = 1 ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1) AS last_body,
       (SELECT e.kind FROM ticket_events e WHERE e.ticket_id = t.id AND e.public = 1 ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1) AS last_kind
     FROM tickets t WHERE t.requester_id = ? ORDER BY (t.status = 'resolved'), t.updated_at DESC LIMIT 100`,
  ).bind(c.get('user').id).all<{
    id: string; number: number; category: Category; status: Status; subject: string; source: string; due_at: number | null; created_at: number; updated_at: number;
    last_public_at: number | null; seen_at: number | null; rating: number | null; last_body: string | null; last_kind: string | null;
  }>();
  return c.json(r.results.map((t) => ({
    id: t.id, number: ticketNo(t.number), category: t.category, status: shownStatus(t.status), subject: t.subject, source: t.source,
    replyBy: t.status === 'new' || t.status === 'open' ? t.due_at : null, createdAt: t.created_at, updatedAt: t.updated_at,
    last: t.last_body ? { kind: t.last_kind, body: t.last_body.slice(0, 160) } : null,
    unread: !!t.last_public_at && t.last_public_at > (t.seen_at ?? 0) && t.last_kind !== 'message', rating: t.rating,
  })));
});

async function mine(c: { env: AppEnv['Bindings']; get: (k: 'user') => { id: string } }, id: string) {
  const t = await c.env.DB.prepare('SELECT * FROM tickets WHERE id = ? AND requester_id = ?').bind(id, c.get('user').id).first<TicketRow>();
  if (!t) fail(404, 'Request not found.');
  return t!;
}

support.get('/tickets/:id', async (c) => {
  const t = await mine(c, c.req.param('id'));
  const events = await c.env.DB.prepare(
    "SELECT id, kind, body, created_at FROM ticket_events WHERE ticket_id = ? AND public = 1 ORDER BY created_at, rowid",
  ).bind(t.id).all<{ id: string; kind: string; body: string; created_at: number }>();
  const b = t.booking_id
    ? await c.env.DB.prepare('SELECT activity, starts_at FROM bookings WHERE id = ? AND (customer_id = ?2 OR companion_id = ?2)').bind(t.booking_id, c.get('user').id)
      .first<{ activity: ActId; starts_at: number }>()
    : null;
  await c.env.DB.prepare('UPDATE tickets SET seen_at = ? WHERE id = ?').bind(now(), t.id).run();
  return c.json({
    id: t.id, number: ticketNo(t.number), category: t.category, status: shownStatus(t.status), subject: t.subject, source: t.source,
    replyBy: t.status === 'new' || t.status === 'open' ? t.due_at : null, createdAt: t.created_at, rating: t.rating,
    canReply: t.status !== 'resolved' || now() - (t.resolved_at ?? 0) < REOPEN_S,
    booking: b ? { act: b.activity, startsAt: b.starts_at } : null,
    events: events.results.map((e) => ({ id: e.id, kind: e.kind, body: e.body, at: e.created_at, mine: e.kind === 'message' })),
  });
});

/** A new request from the app. Body: { category, message, bookingId? }. */
support.post('/tickets', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ category?: string; message?: string; bookingId?: string | null }>();
  const category = APP_CATEGORIES.includes(b.category as Category) ? (b.category as Category) : null;
  if (!category) fail(400, 'Choose what it’s about.');
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  if (message.length < 10) fail(400, 'Tell us a bit more (at least 10 characters).');
  if (message.length > 2000) fail(400, 'That’s too long. Keep it under 2,000 characters.');
  const today = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM tickets WHERE requester_id = ? AND created_at > ?').bind(u.id, now() - 86400).first<{ n: number }>();
  if ((today?.n ?? 0) >= 10) fail(429, 'You’ve sent a lot of requests today. We’ll answer those first.');
  let bookingId: string | null = null, aboutId: string | null = null;
  if (b.bookingId) {
    const bk = await c.env.DB.prepare('SELECT id, customer_id, companion_id FROM bookings WHERE id = ? AND (customer_id = ?2 OR companion_id = ?2)')
      .bind(b.bookingId, u.id).first<{ id: string; customer_id: string; companion_id: string }>();
    if (!bk) fail(400, 'That booking isn’t yours.');
    bookingId = bk!.id;
    aboutId = category === 'safety' ? (bk!.customer_id === u.id ? bk!.companion_id : bk!.customer_id) : null;
  }
  const first = message.split('\n')[0].trim();
  const subject = first.length > 80 ? `${first.slice(0, 77).trimEnd()}…` : first;
  const priority: Priority = category === 'safety' ? 'high' : 'normal';
  const tk = await openTicket(c.env, {
    category: category!, priority, subject, source: 'app', requesterId: u.id, aboutId, bookingId, message, ack: true,
    system: 'Sent from Help & support in the app.',
  }, c.executionCtx);
  if (priority === 'high') {
    const who = await c.env.DB.prepare('SELECT name, email FROM users WHERE id = ?').bind(u.id).first<{ name: string; email: string }>();
    c.executionCtx.waitUntil(alertAdmins(c.env, `Safety request ${ticketNo(tk.number)}: ${who?.name || who?.email}`,
      `${who?.name || 'Someone'} (${who?.email}) wrote under Help & support:\n\n${message}\n\nAnswer it under Tickets in the admin panel.`).catch(() => undefined));
  }
  return c.json({ id: tk.id, number: ticketNo(tk.number) }, 201);
});

/** The requester writes again: the ticket opens (again) and the team has a fresh reply window. */
support.post('/tickets/:id/messages', async (c) => {
  const t = await mine(c, c.req.param('id'));
  const { body } = await c.req.json<{ body?: string }>();
  const text = typeof body === 'string' ? body.trim() : '';
  if (text.length < 1) fail(400, 'Write a message first.');
  if (text.length > 2000) fail(400, 'That’s too long. Keep it under 2,000 characters.');
  if (t.status === 'resolved' && now() - (t.resolved_at ?? 0) >= REOPEN_S) fail(409, 'This request is closed. Start a new one under Help & support.');
  await addEvent(c.env, t.id, 'message', text, { authorId: c.get('user').id, public: true });
  await c.env.DB.prepare("UPDATE tickets SET status = 'open', due_at = ?2, resolved_at = NULL, seen_at = ?3 WHERE id = ?1")
    .bind(t.id, now() + REPLY_S[t.priority], now()).run();
  return c.json({ ok: true }, 201);
});

/** "Did this solve it?" after it was resolved. No: it opens again. */
support.post('/tickets/:id/rating', async (c) => {
  const t = await mine(c, c.req.param('id'));
  const { solved } = await c.req.json<{ solved?: boolean }>();
  if (typeof solved !== 'boolean') fail(400, 'Choose yes or no.');
  if (t.status !== 'resolved') fail(409, 'You can say whether it was solved once it’s resolved.');
  await c.env.DB.prepare('UPDATE tickets SET rating = ? WHERE id = ?').bind(solved ? 1 : 0, t.id).run();
  await addEvent(c.env, t.id, 'system', solved ? 'The requester says this solved it.' : 'The requester says this didn’t solve it.');
  if (!solved) {
    await c.env.DB.prepare("UPDATE tickets SET status = 'open', due_at = ?2, resolved_at = NULL WHERE id = ?1").bind(t.id, now() + REPLY_S[t.priority]).run();
    await addEvent(c.env, t.id, 'auto', REOPENED_TEXT, { public: true });
  }
  return c.json({ ok: true });
});

// ---------------- The team ----------------

type Who = { name: string | null; email: string | null; display_name: string | null; comp_status: string | null };
/** Companions go by their listing name; customers by their name, else their email. */
const nameOf = (w: Partial<Who> | null | undefined) => (w ? (w.comp_status === 'approved' && w.display_name) || w.name?.trim() || w.email || 'Someone' : 'Someone');
const PRIORITY_RANK = "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END";

type ListRow = TicketRow & {
  r_name: string | null; r_email: string | null; r_comp: string | null; r_comp_status: string | null;
  a_name: string | null; a_email: string | null; a_comp: string | null; a_comp_status: string | null;
  b_act: ActId | null; b_start: number | null; b_customer: string | null; b_companion: string | null;
};

/** How the requester relates to the ticket: their side of the booking, or what they are on ZeitMit. */
function roleOf(t: ListRow) {
  if (!t.requester_id) return t.requester_email ? 'Website' : 'Automatic';
  if (t.b_companion === t.requester_id) return 'Companion';
  if (t.b_customer === t.requester_id) return 'Customer';
  return t.r_comp_status === 'approved' ? 'Companion' : 'Customer';
}

const LIST_SQL = `SELECT t.*, ru.name AS r_name, ru.email AS r_email, rc.display_name AS r_comp, rc.status AS r_comp_status,
    au.name AS a_name, au.email AS a_email, ac.display_name AS a_comp, ac.status AS a_comp_status,
    b.activity AS b_act, b.starts_at AS b_start, b.customer_id AS b_customer, b.companion_id AS b_companion
  FROM tickets t
  LEFT JOIN users ru ON ru.id = t.requester_id LEFT JOIN companions rc ON rc.user_id = t.requester_id
  LEFT JOIN users au ON au.id = t.about_id LEFT JOIN companions ac ON ac.user_id = t.about_id
  LEFT JOIN bookings b ON b.id = t.booking_id`;

const toListItem = (t: ListRow) => ({
  id: t.id, number: ticketNo(t.number), category: t.category, priority: t.priority, status: t.status, subject: t.subject, source: t.source,
  dueAt: t.status === 'new' || t.status === 'open' ? t.due_at : null, createdAt: t.created_at, updatedAt: t.updated_at, resolvedAt: t.resolved_at,
  requester: t.requester_id ? { name: nameOf({ name: t.r_name, email: t.r_email, display_name: t.r_comp, comp_status: t.r_comp_status }), role: roleOf(t) }
    : t.requester_email ? { name: t.requester_name || t.requester_email, role: 'Website' } : { name: 'ZeitMit', role: 'Automatic' },
  about: t.about_id ? nameOf({ name: t.a_name, email: t.a_email, display_name: t.a_comp, comp_status: t.a_comp_status }) : null,
  booking: t.b_act && t.b_start ? { act: ACT_LABEL[t.b_act], when: berlinWhen(t.b_start).full } : null,
  rating: t.rating,
});

/** The queue. ?view=action|urgent|waiting|resolved|all, ?category=…, ?q= (number, subject, person, booking). */
ticketsAdmin.get('/', async (c) => {
  await backfillTickets(c.env).catch((e) => console.error('Ticket backfill', e));
  const view = c.req.query('view') ?? 'action';
  const category = c.req.query('category');
  const q = (c.req.query('q') ?? '').trim();
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (view === 'action') where.push("t.status IN ('new', 'open')");
  else if (view === 'urgent') where.push("t.status <> 'resolved' AND t.priority = 'urgent'");
  else if (view === 'waiting') where.push("t.status = 'waiting'");
  else if (view === 'resolved') where.push("t.status = 'resolved'");
  if (category && CATEGORIES.includes(category as Category)) { where.push('t.category = ?'); args.push(category); }
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const num = q.replace(/^zt-?/i, '');
    where.push(`(t.subject LIKE ? OR CAST(t.number AS TEXT) = ? OR ru.email LIKE ? OR ru.name LIKE ? OR rc.display_name LIKE ? OR t.requester_email LIKE ?
      OR t.requester_name LIKE ? OR au.email LIKE ? OR au.name LIKE ? OR ac.display_name LIKE ? OR t.booking_id = ?)`);
    args.push(like, num, like, like, like, like, like, like, like, like, q);
  }
  const order = view === 'resolved' ? 't.resolved_at DESC' : `(t.status = 'resolved'), ${PRIORITY_RANK}, COALESCE(t.due_at, 9000000000), t.created_at DESC`;
  const r = await c.env.DB.prepare(`${LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT 200`).bind(...args).all<ListRow>();
  const counts = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(status IN ('new', 'open')), 0) AS action, COALESCE(SUM(status <> 'resolved' AND priority = 'urgent'), 0) AS urgent,
       COALESCE(SUM(status = 'waiting'), 0) AS waiting, COALESCE(SUM(status IN ('new', 'open') AND due_at <= ?1), 0) AS dueToday,
       COALESCE(SUM(status IN ('new', 'open') AND due_at < ?2), 0) AS overdue, COALESCE(SUM(status = 'resolved' AND resolved_at > ?3), 0) AS resolvedWeek
     FROM tickets`,
  ).bind(endOfToday(), now(), now() - 7 * 86400).first<Record<string, number>>();
  return c.json({ tickets: r.results.map(toListItem), counts });
});

/** A person around a ticket, with what helps judge it: bookings, reports in 60 days, how others felt with them. */
async function person(env: AppEnv['Bindings'], id: string | null) {
  if (!id) return null;
  const p = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.suspended, u.id_status, u.language, u.ui_lang, cp.display_name, cp.status AS comp_status, cp.id_verified,
       (SELECT COUNT(*) FROM bookings b WHERE (b.customer_id = u.id OR b.companion_id = u.id) AND b.paid = 1) AS bookings,
       (SELECT COUNT(*) FROM reports r WHERE r.target_id = u.id AND r.created_at > ?2) AS reports60,
       (SELECT ROUND(AVG(f.stars), 1) FROM meet_feedback f WHERE f.about_id = u.id) AS respect,
       (SELECT COUNT(*) FROM meet_feedback f WHERE f.about_id = u.id AND f.safe = 'no') AS unsafe
     FROM users u LEFT JOIN companions cp ON cp.user_id = u.id WHERE u.id = ?1`,
  ).bind(id, now() - 60 * 86400).first<Who & {
    id: string; role: string; suspended: number; id_status: string; language: string | null; ui_lang: string | null; id_verified: number | null;
    bookings: number; reports60: number; respect: number | null; unsafe: number;
  }>();
  if (!p) return null;
  return {
    id: p.id, name: nameOf(p), email: p.email, companion: p.comp_status === 'approved', admin: p.role === 'admin', suspended: !!p.suspended,
    // Customers pass the ID check; approved companions had their ID checked when they applied.
    idChecked: p.id_status === 'approved' || p.id_verified === 1, bookings: p.bookings, reports60: p.reports60, respect: p.respect, unsafe: p.unsafe,
    lang: p.language === 'de' || p.language === 'en' ? p.language : p.ui_lang === 'de' ? 'de' : 'en',
  };
}

ticketsAdmin.get('/:id', async (c) => {
  const t = await loadTicket(c.env, c.req.param('id'));
  const [events, requester, about, booking, related] = await Promise.all([
    c.env.DB.prepare(
      `SELECT e.id, e.kind, e.body, e.public, e.created_at, e.author_id, u.name AS author_name, u.email AS author_email, u.role AS author_role
       FROM ticket_events e LEFT JOIN users u ON u.id = e.author_id WHERE e.ticket_id = ? ORDER BY e.created_at, e.rowid`,
    ).bind(t.id).all<{ id: string; kind: string; body: string; public: number; created_at: number; author_id: string | null; author_name: string | null; author_email: string | null; author_role: string | null }>(),
    person(c.env, t.requester_id),
    person(c.env, t.about_id),
    t.booking_id ? c.env.DB.prepare(
      `SELECT b.id, b.activity, b.starts_at, b.ends_at, b.place, b.total, b.fee, b.subtotal, b.status, b.pay_status, b.customer_id, b.companion_id,
         (SELECT name FROM users WHERE id = b.customer_id) AS customer_name, (SELECT display_name FROM companions WHERE user_id = b.companion_id) AS companion_name,
         (SELECT at FROM arrivals a WHERE a.booking_id = b.id AND a.side = 'customer') AS arr_customer,
         (SELECT at FROM arrivals a WHERE a.booking_id = b.id AND a.side = 'companion') AS arr_companion
       FROM bookings b WHERE b.id = ?`,
    ).bind(t.booking_id).first<{
      id: string; activity: ActId; starts_at: number; ends_at: number; place: string; total: number; fee: number; subtotal: number; status: string; pay_status: string;
      customer_id: string; companion_id: string; customer_name: string | null; companion_name: string | null; arr_customer: number | null; arr_companion: number | null;
    }>() : null,
    c.env.DB.prepare(
      `SELECT id, number, subject, status, created_at FROM tickets WHERE id <> ?1 AND ((?2 IS NOT NULL AND about_id = ?2) OR (?3 IS NOT NULL AND booking_id = ?3))
       ORDER BY created_at DESC LIMIT 10`,
    ).bind(t.id, t.about_id, t.booking_id).all<{ id: string; number: number; subject: string; status: Status; created_at: number }>(),
  ]);
  let context: Record<string, unknown> | null = null;
  if (t.source === 'checkin' && t.source_ref) {
    const k = await c.env.DB.prepare('SELECT status, contact_name, contact_phone, last_lat, last_lng, last_loc_at, share_token, share_base, sos_at FROM checkins WHERE id = ?')
      .bind(t.source_ref).first<{ status: string; contact_name: string; contact_phone: string; last_lat: number | null; last_lng: number | null; last_loc_at: number | null; share_token: string | null; share_base: string | null; sos_at: number | null }>();
    if (k) context = { kind: 'checkin', status: k.status, contactName: k.contact_name, contactPhone: k.contact_phone, lat: k.last_lat, lng: k.last_lng, locAt: k.last_loc_at, sosAt: k.sos_at, live: k.share_token && k.share_base ? `${k.share_base}/t/${k.share_token}` : null };
  } else if (t.source === 'feedback' && t.source_ref) {
    const f = await c.env.DB.prepare('SELECT safe, stars, tags, note FROM meet_feedback WHERE id = ?').bind(t.source_ref).first<{ safe: string; stars: number; tags: string; note: string }>();
    if (f) context = { kind: 'feedback', safe: f.safe, stars: f.stars, tags: parseJson<string[]>(f.tags, []), note: f.note };
  } else if ((t.source === 'report' || t.source === 'not-same-person') && t.source_ref) {
    const r = await c.env.DB.prepare('SELECT reason FROM reports WHERE id = ?').bind(t.source_ref).first<{ reason: string }>();
    if (r) context = { kind: 'report', reason: r.reason };
  } else if (t.source === 'flagged-chat' && t.source_ref) {
    const m = await c.env.DB.prepare(
      'SELECT m.body, m.created_at, u.name, u.email FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.conversation_id = ? AND m.flagged = 1 ORDER BY m.created_at DESC LIMIT 10',
    ).bind(t.source_ref).all<{ body: string; created_at: number; name: string | null; email: string }>();
    context = { kind: 'chat', messages: m.results.map((x) => ({ from: x.name?.trim() || x.email, body: x.body, at: x.created_at })) };
  }
  return c.json({
    id: t.id, number: ticketNo(t.number), category: t.category, priority: t.priority, status: t.status, subject: t.subject, source: t.source,
    dueAt: t.status === 'new' || t.status === 'open' ? t.due_at : null, createdAt: t.created_at, resolvedAt: t.resolved_at, rating: t.rating,
    canReply: !!(t.requester_id || t.requester_email),
    requester: requester ?? (t.requester_email ? { name: t.requester_name || t.requester_email, email: t.requester_email, website: true, lang: 'en' } : null),
    about, context,
    booking: booking ? {
      id: booking.id, act: ACT_LABEL[booking.activity], video: booking.activity === 'call', when: `${berlinWhen(booking.starts_at).full}–${berlinWhen(booking.ends_at).time}`, startsAt: booking.starts_at,
      place: booking.place, total: euros(booking.total), fee: euros(booking.fee), subtotal: euros(booking.subtotal), status: booking.status, payStatus: booking.pay_status,
      customer: { id: booking.customer_id, name: booking.customer_name?.trim().split(/\s+/)[0] || 'Customer' },
      companion: { id: booking.companion_id, name: booking.companion_name || 'Companion' },
      arrived: { customer: booking.arr_customer ? berlinWhen(booking.arr_customer).time : null, companion: booking.arr_companion ? berlinWhen(booking.arr_companion).time : null },
    } : null,
    related: related.results.map((x) => ({ id: x.id, number: ticketNo(x.number), subject: x.subject, status: x.status })),
    events: events.results.map((e) => ({
      id: e.id, kind: e.kind, body: e.body, public: !!e.public, at: e.created_at,
      author: e.author_id ? (e.author_role === 'admin' ? (e.author_name?.trim() || e.author_email || 'Team') : e.author_name?.trim() || e.author_email || 'Requester') : null,
      team: e.author_role === 'admin',
    })),
    replies: SAVED_REPLIES,
  });
});

/** Priority and status. Body: { priority?, status? }. */
ticketsAdmin.patch('/:id', async (c) => {
  const t = await loadTicket(c.env, c.req.param('id'));
  const b = await c.req.json<{ priority?: string; status?: string }>();
  const me = c.get('user').id;
  if (b.priority !== undefined) {
    if (!PRIORITIES.includes(b.priority as Priority)) fail(400, 'Unknown priority.');
    const p = b.priority as Priority;
    if (p !== t.priority) {
      const due = t.status === 'new' || t.status === 'open' ? now() + REPLY_S[p] : null;
      await c.env.DB.prepare('UPDATE tickets SET priority = ?2, due_at = ?3, updated_at = ?4 WHERE id = ?1').bind(t.id, p, due, now()).run();
      await addEvent(c.env, t.id, 'system', `Priority: ${PRIORITY_LABEL[t.priority]} → ${PRIORITY_LABEL[p]}`, { authorId: me });
      t.priority = p;
      t.due_at = due;
    }
  }
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status as Status)) fail(400, 'Unknown status.');
    await setStatus(c.env, t, b.status as Status, me, c.executionCtx);
  }
  return c.json({ ok: true });
});

/** A reply to the requester. Body: { body, email?, resolve? }: waiting on them afterwards, or resolved. */
ticketsAdmin.post('/:id/reply', async (c) => {
  const t = await loadTicket(c.env, c.req.param('id'));
  const b = await c.req.json<{ body?: string; email?: boolean; resolve?: boolean }>();
  await replyToRequester(c.env, t, String(b.body ?? ''), { by: c.get('user').id, email: !!b.email, resolve: !!b.resolve }, c.executionCtx);
  return c.json({ ok: true });
});

/** An internal note: only the team sees it. */
ticketsAdmin.post('/:id/note', async (c) => {
  const t = await loadTicket(c.env, c.req.param('id'));
  const { body } = await c.req.json<{ body?: string }>();
  const text = String(body ?? '').trim();
  if (text.length < 2) fail(400, 'Write a note first.');
  await addEvent(c.env, t.id, 'note', text, { authorId: c.get('user').id });
  if (t.status === 'new') await setStatus(c.env, t, 'open', c.get('user').id, c.executionCtx);
  return c.json({ ok: true });
});

/**
 * Actions, written into the ticket's history. Body: { action: 'refund' | 'release' | 'warn' | 'suspend', userId? }.
 * Refund and release need the ticket's booking; a warning and a suspension go to `userId` (default: who it's about).
 */
ticketsAdmin.post('/:id/action', async (c) => {
  const t = await loadTicket(c.env, c.req.param('id'));
  const b = await c.req.json<{ action?: string; userId?: string }>();
  const me = c.get('user').id;
  let done = '';
  if (b.action === 'refund' || b.action === 'release') {
    if (!t.booking_id) fail(409, 'This ticket has no booking.');
    if (b.action === 'refund') {
      const amount = await refundBySupport(c.env, t.booking_id!, c.executionCtx);
      done = `Refunded ${euros(amount)} to the customer.`;
    } else {
      const amount = await releaseBySupport(c.env, t.booking_id!, c.executionCtx);
      done = `Released ${euros(amount)} to the companion.`;
    }
  } else if (b.action === 'warn' || b.action === 'suspend') {
    const target = b.userId || t.about_id;
    if (!target) fail(409, 'Choose who this is for.');
    if (target !== t.about_id && target !== t.requester_id) {
      const inBooking = t.booking_id && await c.env.DB.prepare('SELECT 1 FROM bookings WHERE id = ? AND (customer_id = ?2 OR companion_id = ?2)').bind(t.booking_id, target).first();
      if (!inBooking) fail(400, 'That person isn’t part of this ticket.');
    }
    const p = await person(c.env, target!);
    if (!p) fail(404, 'That account doesn’t exist any more.');
    if (p!.admin) fail(400, 'You can’t do that to an admin.');
    if (b.action === 'warn') {
      await notify(c.env, target!, { icon: 'shield-alert', tone: 'warning', title: WARNING.title, body: WARNING.body, go: '' }, c.executionCtx);
      done = `Warning sent to ${p!.name}.`;
    } else {
      if (p!.suspended) fail(409, `${p!.name} is suspended already.`);
      await c.env.DB.prepare('UPDATE users SET suspended = 1 WHERE id = ?').bind(target).run();
      done = `${p!.name}’s account suspended.`;
    }
  } else {
    fail(400, 'Unknown action.');
  }
  await addEvent(c.env, t.id, 'action', done, { authorId: me });
  if (t.status === 'new') await setStatus(c.env, t, 'open', me, c.executionCtx);
  return c.json({ ok: true, done });
});

/** The team opens a ticket themselves (a call, an email). Body: { subject, category, priority, email?, bookingId?, note? }. */
ticketsAdmin.post('/', async (c) => {
  const b = await c.req.json<{ subject?: string; category?: string; priority?: string; email?: string; bookingId?: string; note?: string }>();
  const subject = String(b.subject ?? '').trim();
  if (subject.length < 3) fail(400, 'Give it a short subject.');
  const category = CATEGORIES.includes(b.category as Category) ? (b.category as Category) : 'other';
  const priority = PRIORITIES.includes(b.priority as Priority) ? (b.priority as Priority) : 'normal';
  const email = String(b.email ?? '').trim().toLowerCase();
  const user = email ? await c.env.DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first<{ id: string }>() : null;
  if (email && !user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'That email address doesn’t look right.');
  const booking = b.bookingId ? await c.env.DB.prepare('SELECT id FROM bookings WHERE id = ?').bind(b.bookingId.trim()).first<{ id: string }>() : null;
  if (b.bookingId && !booking) fail(400, 'No booking with that reference.');
  const tk = await openTicket(c.env, {
    category, priority, subject, source: 'team', requesterId: user?.id ?? null, requesterEmail: user ? null : email || null, bookingId: booking?.id ?? null,
    system: 'Opened by the team.',
  });
  if (b.note?.trim()) await addEvent(c.env, tk.id, 'note', b.note.trim(), { authorId: c.get('user').id });
  return c.json({ id: tk.id, number: ticketNo(tk.number) }, 201);
});
