// Support desk (migration 0029): everything that needs the ZeitMit team becomes a ticket with a number (ZT-1001), a
// priority and a reply deadline. This file opens tickets (once per report, check-in, message…), keeps their history,
// answers the person who raised one, and runs the automatic parts: the first reply, closing messages, and tickets for
// payments that wait for a decision. Routes are in routes/tickets.ts.
import type { Env } from '../types';
import { notify, sendEmail } from './notify';
import { addDays, dateIn, DEFAULT_TZ, localToUnix } from './time';
import { berlinWhen, euros, fail, newId, now } from './util';

type Ctx = { waitUntil(p: Promise<unknown>): void };

export type Category = 'safety' | 'report' | 'feedback' | 'payment' | 'account' | 'website' | 'other';
export type Priority = 'urgent' | 'high' | 'normal' | 'low';
export type Status = 'new' | 'open' | 'waiting' | 'resolved';
export const CATEGORIES: Category[] = ['safety', 'report', 'feedback', 'payment', 'account', 'website', 'other'];
export const PRIORITIES: Priority[] = ['urgent', 'high', 'normal', 'low'];
export const STATUSES: Status[] = ['new', 'open', 'waiting', 'resolved'];
/** How long the team has to answer: urgent 1 hour, high 4 hours, normal a day, low 2 days. */
export const REPLY_S: Record<Priority, number> = { urgent: 3600, high: 4 * 3600, normal: 24 * 3600, low: 2 * 86400 };
export const STATUS_LABEL: Record<Status, string> = { new: 'New', open: 'Open', waiting: 'Waiting on the customer', resolved: 'Resolved' };
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
/** A resolved ticket the requester answers within this long opens again; after that they start a new one. */
export const REOPEN_S = 30 * 86400;
export const ticketNo = (n: number) => `ZT-${n}`;

export type TicketRow = {
  id: string; number: number; category: Category; priority: Priority; status: Status; subject: string; source: string;
  source_ref: string | null; requester_id: string | null; requester_email: string | null; requester_name: string | null;
  about_id: string | null; booking_id: string | null; due_at: number | null; rating: number | null; created_at: number;
  updated_at: number; resolved_at: number | null; last_public_at: number | null; seen_at: number | null;
};

const SAFETY: Category[] = ['safety', 'report', 'feedback'];
/** Report reasons about someone's safety: answered within 4 hours (the rest within a day). */
const HIGH_REASONS = ['Asked for something sexual', 'Harassment or hate', 'Fake profile or impersonation', 'Not the person from the profile', 'Not the person from the booking'];
export const reportPriority = (reason: string): Priority => (HIGH_REASONS.includes(reason) ? 'high' : 'normal');

/** The automatic first reply (English: the app and the push show it in the person's language). */
export function ackText(t: { number: number; priority: Priority; category: Category }) {
  if (t.priority === 'urgent') return 'We got your alert, and our team is looking at it now. In danger? Call 112 (or 110 for the police).';
  if (SAFETY.includes(t.category)) {
    return `Thanks for telling us. Your report is ${ticketNo(t.number)}. Our safety team replies within ${t.priority === 'high' ? '4 hours' : 'a day'}. Unsafe right now? Call 110.`;
  }
  return `Thanks for your message. Your request is ${ticketNo(t.number)}. We reply within ${t.priority === 'low' ? '2 days' : 'a day'}.`;
}
/** Sent when the team closes a ticket without having written to the requester. */
const closedText = (c: Category) => (SAFETY.includes(c)
  ? 'We’ve looked into this and closed it. Thank you for helping keep ZeitMit safe.'
  : 'We’ve looked into this and closed your request. If you still need help, reply here.');
export const REOPENED_TEXT = 'Sorry it isn’t solved yet. We’ve opened your request again and will get back to you.';
export const WARNING = {
  title: 'A warning from ZeitMit',
  body: 'We received a report about you. Please keep to our community guidelines: public places, nothing sexual, no contact or payment outside ZeitMit. If it happens again, we may suspend your account.',
};

/** Sends someone the formal warning (a notification and a push) and counts it on their account. */
export async function sendWarning(env: Env, userId: string, ctx?: Ctx) {
  await env.DB.prepare('UPDATE users SET warnings = warnings + 1, warned_at = ? WHERE id = ?').bind(now(), userId).run();
  await notify(env, userId, { icon: 'shield-alert', tone: 'warning', title: WARNING.title, body: WARNING.body, go: '' }, ctx);
}

/** Ready-made answers for the team; `action` runs with it when they tick the box. {name}: the requester's first name. */
export const SAVED_REPLIES: { id: string; title: string; action?: 'refund' | 'release' | 'warn' | 'suspend'; en: string; de: string }[] = [
  {
    id: 'refunded', title: 'Refunded in full, action taken', action: 'refund',
    en: 'Hi {name}, thanks for reporting this. We’ve refunded your booking in full and acted on the other person’s account. The money is back on your card within 5–10 days.',
    de: 'Hallo {name}, danke für deine Meldung. Wir haben dir die Buchung vollständig erstattet und das Konto der anderen Person geprüft. Das Geld ist in 5–10 Tagen wieder auf deiner Karte.',
  },
  {
    id: 'details', title: 'We need a few more details',
    en: 'Hi {name}, thanks for getting in touch. Could you tell us a bit more about what happened, and when? Your answer helps us act quickly.',
    de: 'Hallo {name}, danke für deine Nachricht. Kannst du uns etwas mehr dazu sagen, was passiert ist und wann? Deine Antwort hilft uns, schnell zu handeln.',
  },
  {
    id: 'warned', title: 'Warning sent to the other person', action: 'warn',
    en: 'Hi {name}, thanks for telling us. We’ve reviewed it and sent the other person a formal warning. If anything like this happens again, please report it straight away.',
    de: 'Hallo {name}, danke, dass du es uns gesagt hast. Wir haben es geprüft und der anderen Person eine Verwarnung geschickt. Falls so etwas wieder passiert, melde es bitte sofort.',
  },
  {
    id: 'suspended', title: 'Account suspended', action: 'suspend',
    en: 'Hi {name}, thank you for your report. We’ve reviewed it and taken action on the other person’s account. For privacy reasons we can’t share details.',
    de: 'Hallo {name}, danke für deine Meldung. Wir haben sie geprüft und Maßnahmen beim Konto der anderen Person ergriffen. Aus Datenschutzgründen können wir keine Details nennen.',
  },
  {
    id: 'released', title: 'Payment released to the companion', action: 'release',
    en: 'Hi {name}, we’ve checked the meet-up and released the payment to the companion. Thanks for your patience.',
    de: 'Hallo {name}, wir haben das Treffen geprüft und die Zahlung an die Begleitperson freigegeben. Danke für deine Geduld.',
  },
  {
    id: 'no-action', title: 'Reviewed, no action needed',
    en: 'Hi {name}, thanks for letting us know. We’ve looked into it carefully and didn’t find a rule being broken this time. If something else happens, please tell us again.',
    de: 'Hallo {name}, danke für den Hinweis. Wir haben es sorgfältig geprüft und diesmal keinen Regelverstoß gefunden. Falls noch etwas passiert, sag uns bitte wieder Bescheid.',
  },
];

export type Open = {
  category: Category; priority: Priority; subject: string; source: string; sourceRef?: string | null;
  requesterId?: string | null; requesterEmail?: string | null; requesterName?: string | null;
  aboutId?: string | null; bookingId?: string | null;
  /** What happened, for the team. */
  system?: string;
  /** The requester's own words: the first message they see in the app. */
  message?: string | null;
  /** Send the automatic first reply (and a notification) to the requester. */
  ack?: boolean;
};

const findSource = (env: Env, source: string, ref: string) =>
  env.DB.prepare('SELECT id, number FROM tickets WHERE source = ? AND source_ref = ?').bind(source, ref).first<{ id: string; number: number }>();

/**
 * Opens a ticket, once per source row: if `source` + `sourceRef` already has one, that one is returned (created: false)
 * and nothing is added. Its history starts with what happened, the requester's words and, with `ack`, the automatic
 * reply, which also reaches them as a notification.
 */
export async function openTicket(env: Env, o: Open, ctx?: Ctx): Promise<{ id: string; number: number; created: boolean }> {
  if (o.sourceRef) {
    const had = await findSource(env, o.source, o.sourceRef);
    if (had) return { ...had, created: false };
  }
  const id = newId('tk');
  const t = now();
  let number = 0;
  for (let i = 0; !number; i++) {
    try {
      const row = await env.DB.prepare(
        `INSERT INTO tickets (id, number, category, priority, status, subject, source, source_ref, requester_id, requester_email, requester_name,
           about_id, booking_id, due_at, created_at, updated_at)
         VALUES (?1, (SELECT COALESCE(MAX(number), 1000) + 1 FROM tickets), ?2, ?3, 'new', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13) RETURNING number`,
      ).bind(id, o.category, o.priority, o.subject.trim().slice(0, 140), o.source, o.sourceRef ?? null, o.requesterId ?? null,
        o.requesterEmail ?? null, o.requesterName ?? null, o.aboutId ?? null, o.bookingId ?? null, t + REPLY_S[o.priority], t)
        .first<{ number: number }>();
      number = row?.number ?? 0;
      if (!number) throw new Error('No ticket number');
    } catch (e) {
      // Opened at the same moment by another request (the same source row, or the same next number): look again.
      if (o.sourceRef) {
        const had = await findSource(env, o.source, o.sourceRef);
        if (had) return { ...had, created: false };
      }
      if (i >= 2) throw e;
    }
  }
  const ack = o.ack && o.requesterId ? ackText({ number, priority: o.priority, category: o.category }) : null;
  const message = o.message?.trim() ? o.message.trim().slice(0, 4000) : null;
  const events: [string, string | null, string, number][] = [];
  if (o.system) events.push(['system', null, o.system.slice(0, 2000), 0]);
  if (message) events.push(['message', o.requesterId ?? null, message, 1]);
  if (ack) events.push(['auto', null, ack, 1]);
  const stmts = events.map(([kind, author, body, pub]) =>
    env.DB.prepare('INSERT INTO ticket_events (id, ticket_id, kind, author_id, body, public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(newId('te'), id, kind, author, body, pub, t));
  if (message || ack) stmts.push(env.DB.prepare('UPDATE tickets SET last_public_at = ? WHERE id = ?').bind(t, id));
  if (stmts.length) await env.DB.batch(stmts);
  if (ack) {
    await notify(env, o.requesterId!, {
      icon: 'life-buoy', tone: 'violet', title: SAFETY.includes(o.category) ? 'We got your report' : 'We got your message', body: ack, go: `support:${id}`,
    }, ctx);
  }
  return { id, number, created: true };
}

export async function loadTicket(env: Env, id: string) {
  const t = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<TicketRow>();
  if (!t) fail(404, 'Ticket not found.');
  return t!;
}

/** Adds to a ticket's history. A public event is one the requester sees. */
export async function addEvent(env: Env, ticketId: string, kind: 'message' | 'reply' | 'auto' | 'note' | 'system' | 'action', body: string,
  o: { authorId?: string | null; public?: boolean } = {}) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO ticket_events (id, ticket_id, kind, author_id, body, public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(newId('te'), ticketId, kind, o.authorId ?? null, body.slice(0, 4000), o.public ? 1 : 0, t),
    env.DB.prepare(`UPDATE tickets SET updated_at = ?2${o.public ? ', last_public_at = ?2' : ''} WHERE id = ?1`).bind(ticketId, t),
  ]);
}

/** Has the team written to the requester yet (more than the automatic first reply)? */
const answered = async (env: Env, id: string) =>
  !!(await env.DB.prepare("SELECT 1 FROM ticket_events WHERE ticket_id = ? AND kind = 'reply' LIMIT 1").bind(id).first());

/**
 * Moves a ticket to a status. Waiting on the customer and resolved stop the clock; open again starts a fresh reply
 * window. Resolving also closes what it came from (a report, a feedback answer, a website message), and tells the
 * requester when the team never wrote to them.
 */
export async function setStatus(env: Env, tk: TicketRow, status: Status, by: string | null, ctx?: Ctx) {
  if (tk.status === status) return;
  const t = now();
  const due = status === 'waiting' || status === 'resolved' ? null : tk.status === 'waiting' || tk.status === 'resolved' || !tk.due_at ? t + REPLY_S[tk.priority] : tk.due_at;
  await env.DB.prepare('UPDATE tickets SET status = ?2, due_at = ?3, resolved_at = ?4, updated_at = ?5 WHERE id = ?1')
    .bind(tk.id, status, due, status === 'resolved' ? t : null, t).run();
  await addEvent(env, tk.id, 'system', `Status: ${STATUS_LABEL[status]}`, { authorId: by });
  if (status !== 'resolved') return;
  if (tk.source === 'report' || tk.source === 'not-same-person') {
    await env.DB.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?").bind(tk.source_ref).run();
  } else if (tk.source === 'feedback') {
    await env.DB.prepare("UPDATE meet_feedback SET status = 'reviewed' WHERE id = ?").bind(tk.source_ref).run();
  } else if (tk.source === 'website') {
    await env.DB.prepare("UPDATE site_messages SET status = 'done' WHERE id = ? AND kind = 'contact'").bind(tk.source_ref).run();
  }
  if (tk.requester_id && !(await answered(env, tk.id))) {
    const text = closedText(tk.category);
    await addEvent(env, tk.id, 'auto', text, { public: true });
    await notify(env, tk.requester_id, { icon: 'life-buoy', tone: 'neutral', title: 'Your request is closed', body: text, go: `support:${tk.id}` }, ctx);
  }
}

/** The team answers the requester: in the app with a notification, and by email to a website visitor or when asked. */
export async function replyToRequester(env: Env, tk: TicketRow, body: string, o: { by: string; email?: boolean; resolve?: boolean }, ctx?: Ctx) {
  if (!tk.requester_id && !tk.requester_email) fail(409, 'Nobody to reply to: the system opened this ticket. Add an internal note instead.');
  const text = body.trim();
  if (text.length < 2) fail(400, 'Write a reply first.');
  await addEvent(env, tk.id, 'reply', text, { authorId: o.by, public: true });
  await setStatus(env, tk, o.resolve ? 'resolved' : 'waiting', o.by, ctx);
  if (tk.requester_id) {
    await notify(env, tk.requester_id, { icon: 'life-buoy', tone: 'violet', title: 'ZeitMit replied to your request', body: text.slice(0, 160), go: `support:${tk.id}` }, ctx);
  }
  // By email: always to a website visitor; to a member when the team ticks "Also send by email".
  const member = o.email && tk.requester_id
    ? await env.DB.prepare('SELECT email, language, ui_lang FROM users WHERE id = ?').bind(tk.requester_id).first<{ email: string; language: string | null; ui_lang: string | null }>()
    : null;
  const to = tk.requester_email ?? member?.email ?? null;
  if (to) {
    const site = !member && tk.source === 'website' && tk.source_ref
      ? await env.DB.prepare('SELECT lang FROM site_messages WHERE id = ?').bind(tk.source_ref).first<{ lang: string }>()
      : null;
    const de = member ? (member.language ?? member.ui_lang) === 'de' : site?.lang === 'de';
    const footer = member
      ? de ? 'Du kannst auch in der ZeitMit-App antworten: Einstellungen → Hilfe & Support.' : 'You can also reply in the ZeitMit app: Settings → Help & support.'
      : de ? 'Antworte einfach auf diese E-Mail.' : 'Just reply to this email to answer.';
    const replyTo = (env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim()).find(Boolean);
    const send = sendEmail(env, to, `ZeitMit support · ${ticketNo(tk.number)}`, `${text}\n\n— ZeitMit\n${footer}`, replyTo ? { replyTo } : {}).catch(() => false);
    if (ctx) ctx.waitUntil(send);
    else await send;
  }
}

/** Raises a ticket to urgent (an SOS after a missed check-in): open again, a fresh hour, and the urgent first reply. */
export async function makeUrgent(env: Env, id: string, why: string, ctx?: Ctx) {
  const tk = await loadTicket(env, id);
  if (tk.priority !== 'urgent' || tk.status === 'resolved' || tk.status === 'waiting') {
    await env.DB.prepare("UPDATE tickets SET priority = 'urgent', status = CASE WHEN status = 'new' THEN 'new' ELSE 'open' END, due_at = ?2, resolved_at = NULL, updated_at = ?2 WHERE id = ?1")
      .bind(id, now() + REPLY_S.urgent).run();
  }
  await addEvent(env, id, 'system', why);
  if (tk.requester_id) {
    const text = ackText({ number: tk.number, priority: 'urgent', category: tk.category });
    await addEvent(env, id, 'auto', text, { public: true });
    await notify(env, tk.requester_id, { icon: 'life-buoy', tone: 'violet', title: 'We got your report', body: text, go: `support:${id}` }, ctx);
  }
}

/** Something more about an open matter (another flagged message): added to its ticket, which opens again if closed. */
export async function addToSource(env: Env, source: string, ref: string, text: string) {
  const had = await env.DB.prepare('SELECT * FROM tickets WHERE source = ? AND source_ref = ?').bind(source, ref).first<TicketRow>();
  if (!had) return false;
  if (had.status === 'resolved' || had.status === 'waiting') {
    await env.DB.prepare("UPDATE tickets SET status = 'open', due_at = ?2, resolved_at = NULL WHERE id = ?1").bind(had.id, now() + REPLY_S[had.priority]).run();
  }
  await addEvent(env, had.id, 'system', text);
  return true;
}

/** End of today in Berlin (unix), for "reply due today". */
export function endOfToday() {
  return localToUnix(addDays(dateIn(now(), DEFAULT_TZ), 1), 0, DEFAULT_TZ) ?? now() + 86400;
}

/**
 * Hourly: an in-person meet-up that ended 12+ hours ago whose payment still waits (nobody entered the meet code) opens
 * a payment ticket, so the team releases it to the companion or refunds the customer.
 */
export async function ticketHeldPayments(env: Env) {
  const r = await env.DB.prepare(
    `SELECT b.id, b.total, b.ends_at FROM bookings b
     WHERE b.status = 'confirmed' AND b.pay_status = 'held' AND b.paid = 1 AND b.activity <> 'call' AND b.ends_at < ?1
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.source = 'payment-held' AND t.source_ref = b.id)
     LIMIT 50`,
  ).bind(now() - 12 * 3600).all<{ id: string; total: number; ends_at: number }>();
  for (const b of r.results) {
    await openTicket(env, {
      category: 'payment', priority: 'normal', subject: 'Meet code never entered', source: 'payment-held', sourceRef: b.id, bookingId: b.id,
      system: `The meet-up ended ${berlinWhen(b.ends_at).full} and ${euros(b.total)} is still held: nobody entered the meet code. Release it to the companion or refund the customer.`,
    });
  }
  return r.results.length;
}

/**
 * Tickets for what came in before the support desk existed (open reports, feedback with a concern, SOS and missed
 * check-ins, unanswered website messages). Runs hourly and when the team opens the queue; quiet: nobody is notified.
 */
export async function backfillTickets(env: Env) {
  const reports = await env.DB.prepare(
    `SELECT r.id, r.reporter_id, r.target_id, r.reason, r.booking_id FROM reports r WHERE r.status = 'open'
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.source IN ('report', 'not-same-person') AND t.source_ref = r.id) LIMIT 50`,
  ).all<{ id: string; reporter_id: string; target_id: string; reason: string; booking_id: string | null }>();
  for (const r of reports.results) {
    const same = r.reason.startsWith('Not the person from');
    await openTicket(env, {
      category: 'report', priority: reportPriority(r.reason), subject: same ? 'Not the same person at the meet-up' : `Report: ${r.reason}`,
      source: same ? 'not-same-person' : 'report', sourceRef: r.id, requesterId: r.reporter_id, aboutId: r.target_id, bookingId: r.booking_id,
      system: `Reported in the app: ${r.reason}.`,
    });
  }
  const feedback = await env.DB.prepare(
    `SELECT f.id, f.booking_id, f.from_id, f.about_id, f.safe, f.stars, f.tags, f.note FROM meet_feedback f WHERE f.concern = 1 AND f.status = 'open'
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.source = 'feedback' AND t.source_ref = f.id) LIMIT 50`,
  ).all<{ id: string; booking_id: string; from_id: string; about_id: string; safe: string; stars: number; tags: string; note: string }>();
  for (const f of feedback.results) {
    const tags = (() => { try { return JSON.parse(f.tags || '[]') as string[]; } catch { return []; } })();
    await openTicket(env, feedbackTicket({ id: f.id, bookingId: f.booking_id, from: f.from_id, about: f.about_id, safe: f.safe, stars: f.stars, tags, note: f.note, ack: false }));
  }
  const checkins = await env.DB.prepare(
    `SELECT k.id, k.user_id, k.booking_id, k.status FROM checkins k WHERE k.status IN ('sos', 'alerted')
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.source = 'checkin' AND t.source_ref = k.id) LIMIT 50`,
  ).all<{ id: string; user_id: string; booking_id: string; status: string }>();
  for (const k of checkins.results) {
    await openTicket(env, {
      category: 'safety', priority: k.status === 'sos' ? 'urgent' : 'high', subject: k.status === 'sos' ? 'SOS during a meet-up' : 'Missed check-in during a meet-up',
      source: 'checkin', sourceRef: k.id, requesterId: k.user_id, bookingId: k.booking_id, system: k.status === 'sos' ? 'SOS pressed.' : 'Missed check-in.',
    });
  }
  const site = await env.DB.prepare(
    `SELECT m.id, m.topic, m.name, m.email, m.message FROM site_messages m WHERE m.kind = 'contact' AND m.status = 'new'
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.source = 'website' AND t.source_ref = m.id) LIMIT 50`,
  ).all<{ id: string; topic: string; name: string; email: string; message: string }>();
  for (const m of site.results) await openTicket(env, websiteTicket(m));
}

/** The ticket for a "How did it go?" answer with a concern. */
export function feedbackTicket(f: { id: string; bookingId: string; from: string; about: string; safe: string; stars: number; tags: string[]; note: string; ack: boolean }): Open {
  const high = f.safe === 'no' || f.stars === 1 || f.tags.includes('Crossed boundaries');
  return {
    category: 'feedback', priority: high ? 'high' : 'normal',
    subject: f.safe === 'no' ? 'Didn’t feel safe at a meet-up' : f.safe === 'unsure' ? 'Wasn’t sure they were safe at a meet-up' : 'Concern after a meet-up',
    source: 'feedback', sourceRef: f.id, requesterId: f.from, aboutId: f.about, bookingId: f.bookingId, message: f.note || null,
    system: `“How did it go?” · felt safe: ${f.safe} · respect ${f.stars}/5${f.tags.length ? ` · ${f.tags.join(', ')}` : ''}`,
    ack: f.ack && f.safe === 'no',
  };
}

const TOPIC_LABEL: Record<string, string> = { customers: 'Customer', companions: 'Companion', safety: 'Safety', press: 'Press', partners: 'Partnerships', deletion: 'Account deletion' };
/** The ticket for a message from the website's contact form: answered by email. */
export function websiteTicket(m: { id: string; topic: string; name: string | null; email: string; message: string; lang?: string }): Open {
  const safety = m.topic === 'safety';
  // Deleting an account without the app (Google Play requires this way): the team checks the sender is the account's
  // owner and erases it within a month (GDPR).
  if (m.topic === 'deletion') {
    return {
      category: 'account', priority: 'high', subject: `Account deletion (website): ${m.name || m.email}`, source: 'website', sourceRef: m.id,
      requesterEmail: m.email, requesterName: m.name || null, message: m.message,
      system: `Sent with the website's contact form${m.lang ? ` (language: ${m.lang.toUpperCase()})` : ''}: a request to delete an account without the app. Check that ${m.email} is the account's email (otherwise ask them to write from it), then delete it under Users → their page within one month (GDPR). Replies go to ${m.email} by email.`,
    };
  }
  return {
    category: safety ? 'safety' : 'website', priority: safety ? 'high' : 'low',
    subject: `Website · ${TOPIC_LABEL[m.topic] ?? 'Message'}: ${m.name || m.email}`, source: 'website', sourceRef: m.id,
    requesterEmail: m.email, requesterName: m.name || null, message: m.message,
    system: `Sent with the website's contact form${m.lang ? ` (language: ${m.lang.toUpperCase()})` : ''}. Replies go to ${m.email} by email.`,
  };
}
