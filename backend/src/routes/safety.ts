import { Hono, type Context } from 'hono';
import { addEvent, makeUrgent, openTicket } from '../lib/tickets';
import type { AppEnv, Env } from '../types';
import { VIDEO_ACT } from '../types';
import { alertAdmins, notify, sendEmail } from '../lib/notify';
import { berlinWhen, digits, fail, newId, now } from '../lib/util';
import { createCheckout, getSession, stripeOn } from '../lib/stripe';
import { inBackground, sendGiftInvoice } from '../lib/mail';
import { EMAIL } from './site';

export const safety = new Hono<AppEnv>();

type Checkin = {
  id: string; user_id: string; booking_id: string; contact_name: string; contact_phone: string; contact_email: string | null; share_location: number;
  every_min: number; next_due: number | null; status: string; last_lat: number | null; last_lng: number | null; share_token: string | null;
  last_ok_at: number | null; last_loc_at: number | null; sos_at: number | null; share_base: string | null; created_at: number;
};
type BookingInfo = { id: string; customer_id: string; companion_id: string; activity: string; starts_at: number; duration_h: number; place: string; customer_name: string; companion_name: string };
/** One SOS: pressing it again within 10 minutes (without "I'm safe now" in between) counts as the same one. */
type SosRow = {
  id: string; user_id: string; booking_id: string | null; checkin_id: string | null; lat: number | null; lng: number | null; loc_at: number | null;
  contact_name: string | null; contact_mail: number | null; ticket_id: string | null; presses: number; safe_at: number | null; created_at: number; updated_at: number;
};
type Person = { name: string; email: string; language: string | null; ui_lang: string | null; trusted_name: string | null; trusted_phone: string | null; trusted_email: string | null };

const BOOKING_SELECT = `SELECT b.id, b.customer_id, b.companion_id, b.activity, b.starts_at, b.duration_h, b.place, u.name AS customer_name, cp.display_name AS companion_name
  FROM bookings b JOIN users u ON u.id = b.customer_id JOIN companions cp ON cp.user_id = b.companion_id`;
const BOOKING_INFO = `${BOOKING_SELECT} WHERE b.id = ?`;
/**
 * Check-ins and SOS work around an in-person meet-up: from 2 hours before it starts until 6 hours after it ends. A met
 * booking (the meet code entered, so "completed") counts: the code is entered when they meet, not when they part.
 */
const MEET_WINDOW = { before: 2 * 3600, after: 6 * 3600 };
/** SOS pressed again this soon, without "I'm safe now" in between, is the same emergency (no second email). */
const SAME_SOS_S = 600;
/** At most this many automatic SOS emails to trusted contacts per person a day (the free email plan has a daily limit). */
const CONTACT_MAILS_PER_DAY = 5;
const PHONE = /^\+?[\d ()-]{6,20}$/;

const token = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 24);
const shareUrl = (ck: Pick<Checkin, 'share_token' | 'share_base'>) => (ck.share_token && ck.share_base ? `${ck.share_base}/t/${ck.share_token}` : null);
const first = (n: string) => (n || '').trim().split(/\s+/)[0] || 'Someone';
/** How the trusted contact knows them: the first name, else the start of the email address. */
const known = (p: Pick<Person, 'name' | 'email'>) => (p.name?.trim() ? first(p.name) : p.email.split('@')[0]);
const mapLink = (lat: number | null | undefined, lng: number | null | undefined) => (lat != null && lng != null ? `https://maps.google.com/?q=${lat},${lng}` : null);
/** The optional email of a trusted contact: '' (none), the address, or null (not a valid address). */
const contactEmail = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase().slice(0, 200) : '';
  return !s ? '' : EMAIL.test(s) ? s : null;
};
const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
const mailState = (m: number | null) => (m === 1 ? 'sent' : m === 0 ? 'failed' : 'none');

/** What the app needs to show (and restore) a running check-in. Works for the customer and the companion side. */
function summary(ck: Checkin, bk: BookingInfo, userId: string) {
  const other = userId === bk.customer_id ? bk.companion_name : first(bk.customer_name);
  return {
    id: ck.id, status: ck.status, every: ck.every_min, nextDue: ck.next_due, share: !!ck.share_location,
    contactName: ck.contact_name, contactPhone: ck.contact_phone, contactEmail: ck.contact_email ?? '', shareUrl: shareUrl(ck),
    otherName: other, place: bk.place, startsAt: bk.starts_at, endsAt: bk.starts_at + bk.duration_h * 3600,
  };
}

const person = async (env: Env, id: string) =>
  (await env.DB.prepare('SELECT name, email, language, ui_lang, trusted_name, trusted_phone, trusted_email FROM users WHERE id = ?').bind(id).first<Person>())!;
const saveContact = (env: Env, userId: string, k: { name: string; phone: string; email: string | null }) =>
  env.DB.prepare('UPDATE users SET trusted_name = ?, trusted_phone = ?, trusted_email = ? WHERE id = ?').bind(k.name, k.phone, k.email, userId).run();

/** The in-person meet-up this person is at, about to start or just after (see MEET_WINDOW), nearest first. */
function currentMeet(env: Env, userId: string, bookingId?: string | null) {
  return env.DB.prepare(
    `${BOOKING_SELECT} WHERE (b.customer_id = ?1 OR b.companion_id = ?1) AND b.status IN ('confirmed', 'completed') AND b.activity <> ?2
       AND b.starts_at - ?3 <= ?4 AND b.starts_at + b.duration_h * 3600 + ?5 >= ?4${bookingId ? ' AND b.id = ?6' : ''}
     ORDER BY ABS(b.starts_at - ?4) LIMIT 1`,
  ).bind(userId, VIDEO_ACT, MEET_WINDOW.before, now(), MEET_WINDOW.after, ...(bookingId ? [bookingId] : [])).first<BookingInfo>();
}

/** Start a safety check-in for a meet-up (as the customer or as the companion): before it, or while it's on. */
safety.post('/checkins', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{ bookingId: string; contactName: string; contactPhone: string; contactEmail?: string; save?: boolean; share?: boolean; every?: 0 | 30 | 60 }>();
  const bk = await c.env.DB.prepare(`${BOOKING_INFO} AND (b.customer_id = ? OR b.companion_id = ?) AND b.status IN ('confirmed', 'completed') AND b.starts_at + b.duration_h * 3600 + ? >= ?`)
    .bind(b.bookingId, u.id, u.id, MEET_WINDOW.after, now()).first<BookingInfo>();
  if (!bk) fail(404, 'Check-ins work for confirmed meet-ups, until 6 hours after they end.');
  if (bk!.activity === VIDEO_ACT) fail(409, 'Check-ins are for meet-ups in person. Video dates happen in the app.');
  if (!b.contactName?.trim() || !PHONE.test(b.contactPhone ?? '')) fail(400, 'Add a trusted contact with a phone number.');
  const mail = contactEmail(b.contactEmail);
  if (mail === null) fail(400, 'That email address doesn’t look right.');
  const every = [0, 30, 60].includes(b.every ?? 30) ? (b.every ?? 30) : 30;
  const start = Math.max(now(), bk!.starts_at);
  const end = bk!.starts_at + bk!.duration_h * 3600;
  const nextDue = every ? start + every * 60 : Math.max(end, now() + 15 * 60);
  const id = newId('ck');
  const name = b.contactName.trim().slice(0, 60);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE checkins SET status = 'ended' WHERE user_id = ? AND status IN ('active', 'alerted', 'sos')").bind(u.id),
    c.env.DB.prepare('INSERT INTO checkins (id, user_id, booking_id, contact_name, contact_phone, contact_email, share_location, every_min, next_due, share_token, share_base, last_ok_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, u.id, bk!.id, name, b.contactPhone.trim(), mail || null, b.share === false ? 0 : 1, every, nextDue, token(), new URL(c.req.url).origin, now()),
  ]);
  // Saved for next time, and for an SOS when no check-in is running (unless they said not to).
  if (b.save !== false) await saveContact(c.env, u.id, { name, phone: b.contactPhone.trim(), email: mail || null });
  const ck = await c.env.DB.prepare('SELECT * FROM checkins WHERE id = ?').bind(id).first<Checkin>();
  return c.json(summary(ck!, bk!, u.id), 201);
});

/** The running check-in, so the app can bring the check-in bar back after a restart. */
safety.get('/checkins/active', async (c) => {
  const u = c.get('user');
  const ck = await c.env.DB.prepare("SELECT * FROM checkins WHERE user_id = ? AND status IN ('active', 'alerted', 'sos') ORDER BY created_at DESC LIMIT 1").bind(u.id).first<Checkin>();
  if (!ck) return c.json(null);
  const bk = await c.env.DB.prepare(BOOKING_INFO).bind(ck.booking_id).first<BookingInfo>();
  if (!bk) return c.json(null);
  return c.json(summary(ck, bk, u.id));
});

/** The trusted contact saved for next time (and for an SOS when no check-in is running). */
safety.get('/contact', async (c) => {
  const p = await person(c.env, c.get('user').id);
  return c.json(p?.trusted_name && p.trusted_phone ? { name: p.trusted_name, phone: p.trusted_phone, email: p.trusted_email ?? '' } : null);
});
safety.put('/contact', async (c) => {
  const b = await c.req.json<{ name?: string; phone?: string; email?: string }>().catch(() => ({}) as { name?: string; phone?: string; email?: string });
  const name = (b.name ?? '').trim().slice(0, 60);
  const phone = (b.phone ?? '').trim();
  if (!name || !PHONE.test(phone)) fail(400, 'Add a name and a phone number.');
  const mail = contactEmail(b.email);
  if (mail === null) fail(400, 'That email address doesn’t look right.');
  await saveContact(c.env, c.get('user').id, { name, phone, email: mail || null });
  return c.json({ name, phone, email: mail });
});
safety.delete('/contact', async (c) => {
  await c.env.DB.prepare('UPDATE users SET trusted_name = NULL, trusted_phone = NULL, trusted_email = NULL WHERE id = ?').bind(c.get('user').id).run();
  return c.json({ ok: true });
});

async function mine(env: Env, id: string, userId: string) {
  const ck = await env.DB.prepare("SELECT * FROM checkins WHERE id = ? AND user_id = ? AND status IN ('active', 'alerted', 'sos')").bind(id, userId).first<Checkin>();
  if (!ck) fail(404, 'No active check-in.');
  return ck!;
}

type Loc = { lat?: number; lng?: number };
const validLoc = (l: Loc) => typeof l.lat === 'number' && typeof l.lng === 'number' && Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180;

/** "I'm OK": pushes the next check-in out. Optional live location. After an SOS it means "I'm safe now". */
safety.post('/checkins/:id/ok', async (c) => {
  const ck = await mine(c.env, c.req.param('id'), c.get('user').id);
  const loc = await c.req.json<Loc>().catch(() => ({}) as Loc);
  const has = validLoc(loc) && ck.share_location;
  const next = ck.every_min ? now() + ck.every_min * 60 : ck.next_due;
  await c.env.DB.prepare(`UPDATE checkins SET status = 'active', next_due = ?, last_ok_at = ?, sos_at = NULL${has ? ', last_lat = ?, last_lng = ?, last_loc_at = ?' : ''} WHERE id = ?`)
    .bind(...(has ? [next, now(), loc.lat, loc.lng, now(), ck.id] : [next, now(), ck.id])).run();
  if (ck.status === 'sos') {
    const ev = await c.env.DB.prepare('SELECT * FROM sos_events WHERE checkin_id = ? AND safe_at IS NULL ORDER BY created_at DESC LIMIT 1').bind(ck.id).first<SosRow>();
    if (ev) await allClear(c, ev);
  }
  return c.json({ nextDue: next });
});

safety.post('/checkins/:id/end', async (c) => {
  const ck = await mine(c.env, c.req.param('id'), c.get('user').id);
  await c.env.DB.prepare("UPDATE checkins SET status = 'ended' WHERE id = ?").bind(ck.id).run();
  return c.json({ ok: true });
});

function alertText(ck: Pick<Checkin, 'last_lat' | 'last_lng' | 'contact_name' | 'contact_phone' | 'share_token' | 'share_base'> | null, bk: BookingInfo | null, who: { name: string; email: string }, what: string) {
  const when = bk ? `${berlinWhen(bk.starts_at).full} for ${bk.duration_h} h` : '';
  return [
    `${what}: ${who.name || who.email} (${who.email})`,
    bk ? `Booking: ${first(bk.customer_name)} with ${bk.companion_name}, ${when}, ${bk.place ? `at ${bk.place}` : 'place not set in the booking'}` : 'No meet-up found right now.',
    mapLink(ck?.last_lat, ck?.last_lng) ? `Last location: ${mapLink(ck?.last_lat, ck?.last_lng)}` : 'No location shared.',
    ck?.contact_name ? `Trusted contact: ${ck.contact_name}, ${ck.contact_phone}` : 'No trusted contact.',
    ck && shareUrl(ck) ? `Live page: ${shareUrl(ck)}` : '',
    'In an emergency call 112.',
  ].filter(Boolean).join('\n');
}

// ---------- What the trusted contact gets by email (free): SOS, a missed check-in, and the all clear ----------

type Lang = 'en' | 'de';
const langOf = (p: Pick<Person, 'language' | 'ui_lang'>): Lang => ((p.language ?? p.ui_lang) === 'de' ? 'de' : 'en');
const at = (lang: Lang, unix: number, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-GB', { timeZone: 'Europe/Berlin', hour12: false, ...o }).format(new Date(unix * 1000));
const clockAt = (lang: Lang, unix: number) => at(lang, unix, { hour: '2-digit', minute: '2-digit' });
function meetLine(lang: Lang, bk: BookingInfo | null, userId: string) {
  if (!bk) return null;
  const other = userId === bk.customer_id ? bk.companion_name : first(bk.customer_name);
  const when = at(lang, bk.starts_at, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return lang === 'de' ? `Treffen mit ${other}: ${when}${bk.place ? `, ${bk.place}` : ''}.` : `Meeting ${other}: ${when}${bk.place ? `, ${bk.place}` : ''}.`;
}
const lines = (...l: (string | null | false)[]) => l.filter((x): x is string => x !== null && x !== false).join('\n');

/** Why a trusted contact gets this email and what happens with their details (Art. 14 GDPR), with the privacy policy. */
function contactNote(lang: Lang, a: string, privacy: string | null) {
  return lang === 'de'
    ? lines('', '—', `Warum du diese E-Mail bekommst: ${a} hat dich in der ZeitMit-App als Vertrauensperson angegeben. Wir nutzen deinen Namen, deine Telefonnummer und deine E-Mail-Adresse nur für Sicherheitsnachrichten wie diese, zum Schutz von ${a} (Art. 6 Abs. 1 lit. d und f DSGVO), und löschen sie, wenn ${a} dich entfernt oder das Konto löscht. Antworte einfach auf diese E-Mail, um zu widersprechen oder Auskunft zu bekommen.`,
      privacy && `Datenschutzerklärung: ${privacy}`)
    : lines('', '—', `Why you’re getting this: ${a} named you as their trusted contact in the ZeitMit app. We use your name, phone number and email address only for safety messages like this one, to protect ${a} (Art. 6(1)(d) and (f) GDPR), and delete them when ${a} removes you or deletes their account. To object or ask about your data, just reply to this email.`,
      privacy && `Privacy policy: ${privacy}`);
}
const privacyUrl = (env: Env, lang: Lang) => (env.SITE_URL ? `${env.SITE_URL}${lang === 'de' ? '/datenschutz/' : '/en/privacy/'}` : null);

function sosMail(lang: Lang, a: string, meet: string | null, map: string | null, live: string | null, privacy: string | null) {
  return lang === 'de'
    ? {
      subject: `SOS von ${a} – ZeitMit`,
      text: lines(`${a} hat bei einem über ZeitMit gebuchten Treffen SOS gedrückt. Du bist als Vertrauensperson angegeben.`, '',
        `Ruf ${a} jetzt an.`, meet, map ? `Letzter Standort: ${map}` : 'Es wurde kein Standort geteilt.', live && `Live-Seite (aktualisiert sich jede Minute): ${live}`, '',
        `Wenn du ${a} nicht erreichst, ruf 112 und nenne den Standort.`, '', 'Das ZeitMit-Sicherheitsteam ist auch informiert.', contactNote(lang, a, privacy)),
    }
    : {
      subject: `SOS from ${a} – ZeitMit`,
      text: lines(`${a} pressed SOS during a meet-up booked through ZeitMit. You are their trusted contact.`, '',
        `Call ${a} now.`, meet, map ? `Last location: ${map}` : 'No location was shared.', live && `Live page (updates every minute): ${live}`, '',
        `If you can’t reach ${a}, call 112 and give the location.`, '', 'The ZeitMit safety team has been alerted too.', contactNote(lang, a, privacy)),
    };
}
function missedMail(lang: Lang, a: string, since: string, meet: string | null, live: string | null, privacy: string | null) {
  return lang === 'de'
    ? {
      subject: `${a} hat einen Sicherheits-Check-in verpasst – ZeitMit`,
      text: lines(`${a} ist bei einem über ZeitMit gebuchten Treffen und hat seit ${since} nicht auf einen Sicherheits-Check-in reagiert. Du bist als Vertrauensperson angegeben.`, '',
        `Versuch, ${a} anzurufen.`, meet, live && `Live-Seite mit dem letzten Standort: ${live}`, '',
        `Wenn du ${a} nicht erreichst und dir Sorgen machst, ruf 112.`, '', 'Das ZeitMit-Sicherheitsteam ist auch informiert.', contactNote(lang, a, privacy)),
    }
    : {
      subject: `${a} missed a safety check-in – ZeitMit`,
      text: lines(`${a} is at a meet-up booked through ZeitMit and hasn’t answered a safety check-in since ${since}. You are their trusted contact.`, '',
        `Try calling ${a}.`, meet, live && `Live page with their last location: ${live}`, '',
        `If you can’t reach ${a} and you’re worried, call 112.`, '', 'The ZeitMit safety team has been told too.', contactNote(lang, a, privacy)),
    };
}
const safeMail = (lang: Lang, a: string, time: string, privacy: string | null) => (lang === 'de'
  ? { subject: `${a} ist in Sicherheit – ZeitMit`, text: lines(`${a} hat um ${time} „Ich bin in Sicherheit“ gedrückt. Das SOS ist vorbei.`, '', 'Das ZeitMit-Sicherheitsteam ist informiert.', contactNote(lang, a, privacy)) }
  : { subject: `${a} is safe – ZeitMit`, text: lines(`${a} pressed “I’m safe now” at ${time}. The SOS is over.`, '', 'The ZeitMit safety team has been told.', contactNote(lang, a, privacy)) });

// ---------- SOS ----------

/**
 * SOS, the moment it's pressed: works at any in-person meet-up, whether a check-in runs or not (one is started for it,
 * with the saved trusted contact, so the live page and the team's ticket have everything). The location is shared
 * from now on. The team gets an email, a push and an urgent ticket; the trusted contact an automatic email when we
 * have their address. Pressed again within 10 minutes: the same SOS (no second email), with the newer location.
 */
async function pressSos(c: Context<AppEnv>, b: Loc & { bookingId?: string | null }, given?: Checkin) {
  const env = c.env;
  const u = c.get('user');
  const t = now();
  const loc = validLoc(b) ? { lat: b.lat!, lng: b.lng! } : null;
  const who = await person(env, u.id);
  let ck = given ?? await env.DB.prepare("SELECT * FROM checkins WHERE user_id = ? AND status IN ('active', 'alerted', 'sos') ORDER BY created_at DESC LIMIT 1").bind(u.id).first<Checkin>();
  // A check-in still running from an earlier meet-up (companions can have two in a day) mustn't take over the one the app
  // says they're at now: use that meet-up's own check-in, or start one for it below.
  if (ck && !given && b.bookingId && ck.booking_id !== b.bookingId && await currentMeet(env, u.id, b.bookingId)) {
    ck = await env.DB.prepare("SELECT * FROM checkins WHERE user_id = ? AND booking_id = ? AND status IN ('active', 'alerted', 'sos') ORDER BY created_at DESC LIMIT 1").bind(u.id, b.bookingId).first<Checkin>();
  }
  let bk = ck ? await env.DB.prepare(BOOKING_INFO).bind(ck.booking_id).first<BookingInfo>() : null;
  if (ck) {
    await env.DB.prepare(`UPDATE checkins SET status = 'sos', sos_at = ?, share_location = 1${loc ? ', last_lat = ?, last_lng = ?, last_loc_at = ?' : ''} WHERE id = ?`)
      .bind(...(loc ? [t, loc.lat, loc.lng, t, ck.id] : [t, ck.id])).run();
  } else {
    bk = (await currentMeet(env, u.id, b.bookingId)) ?? (b.bookingId ? await currentMeet(env, u.id) : null);
    if (bk) {
      const id = newId('ck');
      await env.DB.prepare(
        `INSERT INTO checkins (id, user_id, booking_id, contact_name, contact_phone, contact_email, share_location, every_min, next_due, status, share_token, share_base, sos_at, last_lat, last_lng, last_loc_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 0, NULL, 'sos', ?, ?, ?, ?, ?, ?)`,
      ).bind(id, u.id, bk.id, who.trusted_name ?? '', who.trusted_phone ?? '', who.trusted_email, token(), new URL(c.req.url).origin, t, loc?.lat ?? null, loc?.lng ?? null, loc ? t : null).run();
      ck = { id } as Checkin;
    }
  }
  if (ck) ck = await env.DB.prepare('SELECT * FROM checkins WHERE id = ?').bind(ck.id).first<Checkin>();
  const contact = ck ? { name: ck.contact_name, phone: ck.contact_phone, email: ck.contact_email } : { name: who.trusted_name ?? '', phone: who.trusted_phone ?? '', email: who.trusted_email };
  const shown = ck && bk ? summary(ck, bk, u.id) : null;

  // Pressed again within 10 minutes: the same SOS, unless it's at another meet-up.
  const open = await env.DB.prepare('SELECT * FROM sos_events WHERE user_id = ?1 AND safe_at IS NULL AND created_at > ?2 AND (booking_id IS NULL OR ?3 IS NULL OR booking_id = ?3) ORDER BY created_at DESC LIMIT 1')
    .bind(u.id, t - SAME_SOS_S, bk?.id ?? null).first<SosRow>();
  if (open) {
    await env.DB.prepare(`UPDATE sos_events SET presses = presses + 1, updated_at = ?${loc ? ', lat = ?, lng = ?, loc_at = ?' : ''} WHERE id = ?`)
      .bind(...(loc ? [t, loc.lat, loc.lng, t, open.id] : [t, open.id])).run();
    if (open.ticket_id) await addEvent(env, open.ticket_id, 'system', `SOS pressed again${loc ? `. Location: ${mapLink(loc.lat, loc.lng)}` : '.'}`);
    return { id: open.id, at: open.created_at, again: true, contactName: open.contact_name ?? '', contactMail: mailState(open.contact_mail), checkin: shown };
  }

  // The team: email and push to the admins, and an urgent ticket (one per check-in, or per SOS without one).
  const id = newId('sos');
  const lat = loc?.lat ?? ck?.last_lat ?? null;
  const lng = loc?.lng ?? ck?.last_lng ?? null;
  c.executionCtx.waitUntil(alertAdmins(env, `SOS from ${who.name || who.email}`, alertText(ck ?? { last_lat: lat, last_lng: lng, contact_name: contact.name, contact_phone: contact.phone, share_token: null, share_base: null }, bk, who, 'SOS pressed')));
  const tk = await openTicket(env, {
    category: 'safety', priority: 'urgent', subject: 'SOS during a meet-up', source: ck ? 'checkin' : 'sos', sourceRef: ck ? ck.id : id, requesterId: u.id,
    bookingId: bk?.id ?? null, aboutId: bk ? (bk.customer_id === u.id ? bk.companion_id : bk.customer_id) : null, ack: true,
    system: `SOS pressed${loc ? ', with location' : ''}. ${contact.name ? `Trusted contact: ${contact.name} (${contact.phone}).` : 'No trusted contact saved.'}${bk ? '' : ' No meet-up found right now.'}`,
  }, c.executionCtx);
  if (!tk.created) await makeUrgent(env, tk.id, 'SOS pressed.', c.executionCtx);
  // Recorded before the email goes out, so a retry from the app finds it and counts as the same SOS.
  await env.DB.prepare('INSERT INTO sos_events (id, user_id, booking_id, checkin_id, lat, lng, loc_at, contact_name, ticket_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, u.id, bk?.id ?? null, ck?.id ?? null, lat, lng, lat != null ? (loc ? t : ck?.last_loc_at ?? null) : null, contact.name || null, tk.id, t, t).run();

  // The trusted contact: an automatic email when we have their address (at most a few a day).
  let mail: number | null = null;
  if (contact.email) {
    const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM sos_events WHERE user_id = ? AND contact_mail IS NOT NULL AND created_at > ?').bind(u.id, t - 86400).first<{ n: number }>();
    const lang = langOf(who);
    const m = sosMail(lang, known(who), meetLine(lang, bk, u.id), mapLink(lat, lng), ck ? shareUrl(ck) : null, privacyUrl(env, lang));
    const sent = (today?.n ?? 0) < CONTACT_MAILS_PER_DAY && await withTimeout(sendEmail(env, contact.email, m.subject, m.text).catch(() => false), 8000, false);
    mail = sent ? 1 : 0;
    await env.DB.prepare('UPDATE sos_events SET contact_mail = ? WHERE id = ?').bind(mail, id).run();
    await addEvent(env, tk.id, 'system', sent ? `${contact.name || 'The trusted contact'} was emailed automatically (${contact.email}).` : `The automatic email to ${contact.name || 'the trusted contact'} (${contact.email}) didn’t go out.`);
  }
  return { id, at: t, again: false, contactName: contact.name, contactMail: mailState(mail), checkin: shown };
}

/** "I'm safe now" after an SOS: the check-in goes back to normal; the team and (if they were emailed) the contact hear it. */
async function allClear(c: Context<AppEnv>, ev: SosRow) {
  const env = c.env;
  const t = now();
  const res = await env.DB.prepare('UPDATE sos_events SET safe_at = ?, updated_at = ? WHERE id = ? AND safe_at IS NULL').bind(t, t, ev.id).run();
  if (!res.meta.changes) return;
  const ck = ev.checkin_id ? await env.DB.prepare('SELECT * FROM checkins WHERE id = ?').bind(ev.checkin_id).first<Checkin>() : null;
  if (ck?.status === 'sos') {
    await env.DB.prepare("UPDATE checkins SET status = 'active', last_ok_at = ?, sos_at = NULL, next_due = ? WHERE id = ?")
      .bind(t, ck.every_min ? t + ck.every_min * 60 : ck.next_due, ck.id).run();
  }
  const who = await person(env, ev.user_id);
  const mins = Math.max(1, Math.round((t - ev.created_at) / 60));
  if (ev.ticket_id) await addEvent(env, ev.ticket_id, 'system', `${known(who)} pressed “I’m safe now”, ${mins} min after the SOS.`);
  c.executionCtx.waitUntil(alertAdmins(env, `All clear: ${who.name || who.email} is safe`, `${who.name || who.email} pressed “I’m safe now”, ${mins} min after the SOS. The ticket stays open for the team.`, { icon: 'shield-check', tone: 'success' }));
  const email = ck?.contact_email ?? (ev.checkin_id ? null : who.trusted_email);
  if (ev.contact_mail === 1 && email) {
    const lang = langOf(who);
    const m = safeMail(lang, known(who), clockAt(lang, t), privacyUrl(env, lang));
    c.executionCtx.waitUntil(sendEmail(env, email, m.subject, m.text).catch(() => false));
  }
}

const ownSos = async (env: Env, id: string, userId: string) => {
  const ev = await env.DB.prepare('SELECT * FROM sos_events WHERE id = ? AND user_id = ?').bind(id, userId).first<SosRow>();
  if (!ev) fail(404, 'SOS not found.');
  return ev!;
};

/** SOS from the app: during any in-person meet-up, with or without a check-in. */
safety.post('/sos', async (c) => {
  const b = await c.req.json<Loc & { bookingId?: string }>().catch(() => ({}) as Loc & { bookingId?: string });
  return c.json({ ok: true, ...(await pressSos(c, b)) });
});

/** The open SOS (not "safe" yet, from the last 12 hours), so the app can show it again after a restart. */
safety.get('/sos/current', async (c) => {
  const ev = await c.env.DB.prepare('SELECT * FROM sos_events WHERE user_id = ? AND safe_at IS NULL AND created_at > ? ORDER BY created_at DESC LIMIT 1')
    .bind(c.get('user').id, now() - 12 * 3600).first<SosRow>();
  return c.json(ev ? { id: ev.id, at: ev.created_at, contactName: ev.contact_name ?? '', contactMail: mailState(ev.contact_mail) } : null);
});

/** A better location after the SOS (the app sends the quick one first, then a fresh fix). */
safety.post('/sos/:id/location', async (c) => {
  const ev = await ownSos(c.env, c.req.param('id'), c.get('user').id);
  const loc = await c.req.json<Loc>().catch(() => ({}) as Loc);
  if (!validLoc(loc)) fail(400, 'Invalid location.');
  const t = now();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE sos_events SET lat = ?, lng = ?, loc_at = ?, updated_at = ? WHERE id = ?').bind(loc.lat, loc.lng, t, t, ev.id),
    ...(ev.checkin_id ? [c.env.DB.prepare("UPDATE checkins SET last_lat = ?, last_lng = ?, last_loc_at = ? WHERE id = ? AND status <> 'ended'").bind(loc.lat, loc.lng, t, ev.checkin_id)] : []),
  ]);
  if (ev.ticket_id && !ev.safe_at) await addEvent(c.env, ev.ticket_id, 'system', `Updated location: ${mapLink(loc.lat, loc.lng)}`);
  return c.json({ ok: true });
});

/** "I'm safe now". */
safety.post('/sos/:id/safe', async (c) => {
  const ev = await ownSos(c.env, c.req.param('id'), c.get('user').id);
  await allClear(c, ev);
  return c.json({ ok: true });
});

/** SOS from a running check-in (older app versions): the same as POST /sos. */
safety.post('/checkins/:id/sos', async (c) => {
  const ck = await mine(c.env, c.req.param('id'), c.get('user').id);
  const loc = await c.req.json<Loc>().catch(() => ({}) as Loc);
  return c.json({ ok: true, ...(await pressSos(c, loc, ck)) });
});

/** Live location while a check-in is running (only stored when sharing is on: always after an SOS). */
safety.post('/checkins/:id/location', async (c) => {
  const ck = await mine(c.env, c.req.param('id'), c.get('user').id);
  const loc = await c.req.json<Loc>();
  if (!validLoc(loc)) fail(400, 'Invalid location.');
  await c.env.DB.prepare('UPDATE checkins SET last_lat = ?, last_lng = ?, last_loc_at = ? WHERE id = ? AND share_location = 1').bind(loc.lat, loc.lng, now(), ck.id).run();
  return c.json({ ok: true });
});

/**
 * Cron: missed check-ins (10 min grace) are escalated: push to the person, email to the ZeitMit team, and an automatic
 * email to the trusted contact when we have their address.
 */
export async function escalateMissedCheckins(env: Env) {
  const r = await env.DB.prepare("SELECT * FROM checkins WHERE status = 'active' AND next_due < ? LIMIT 100").bind(now() - 600).all<Checkin>();
  for (const ck of r.results) {
    await env.DB.prepare("UPDATE checkins SET status = 'alerted' WHERE id = ?").bind(ck.id).run();
    await notify(env, ck.user_id, { icon: 'shield-alert', tone: 'error', title: 'You missed a check-in', body: `Tap “I’m OK” now. ${ck.contact_name} can see on your live page that you missed it.`, go: 'checkin' });
    const bk = await env.DB.prepare(BOOKING_INFO).bind(ck.booking_id).first<BookingInfo>();
    const who = await env.DB.prepare('SELECT name, email, language, ui_lang, trusted_name, trusted_phone, trusted_email FROM users WHERE id = ?').bind(ck.user_id).first<Person>();
    if (who) await alertAdmins(env, `Missed check-in: ${who.name || who.email}`, alertText(ck, bk, who, 'Missed check-in'));
    const tk = await openTicket(env, {
      category: 'safety', priority: 'high', subject: 'Missed check-in during a meet-up', source: 'checkin', sourceRef: ck.id, requesterId: ck.user_id,
      bookingId: ck.booking_id, aboutId: bk ? (bk.customer_id === ck.user_id ? bk.companion_id : bk.customer_id) : null,
      system: `Missed check-in: no “I’m OK” 10 minutes after it was due. Trusted contact: ${ck.contact_name} (${ck.contact_phone}).`,
    });
    if (!tk.created) await addEvent(env, tk.id, 'system', 'Another check-in was missed.');
    if (ck.contact_email && who) {
      const lang = langOf(who);
      const m = missedMail(lang, known(who), clockAt(lang, ck.last_ok_at ?? ck.created_at), meetLine(lang, bk, ck.user_id), shareUrl(ck), privacyUrl(env, lang));
      const sent = await withTimeout(sendEmail(env, ck.contact_email, m.subject, m.text).catch(() => false), 8000, false);
      await addEvent(env, tk.id, 'system', sent ? `${ck.contact_name} was emailed automatically (${ck.contact_email}).` : `The automatic email to ${ck.contact_name} (${ck.contact_email}) didn’t go out.`);
    }
  }
  return r.results.length;
}

/** Ends check-ins 12 hours after their booking, so live links stop showing anything. */
export async function endOldCheckins(env: Env) {
  await env.DB.prepare(
    "UPDATE checkins SET status = 'ended' WHERE status IN ('active', 'alerted') AND booking_id IN (SELECT id FROM bookings WHERE starts_at + duration_h * 3600 < ?)",
  ).bind(now() - 12 * 3600).run();
}

/** Public live page data for the trusted contact (by private token). */
export async function liveCheckin(env: Env, t: string) {
  if (!/^[a-z0-9]{12,40}$/.test(t)) return null;
  const ck = await env.DB.prepare('SELECT * FROM checkins WHERE share_token = ?').bind(t).first<Checkin>();
  if (!ck) return null;
  const bk = await env.DB.prepare(BOOKING_INFO).bind(ck.booking_id).first<BookingInfo>();
  if (!bk) return null;
  const self = ck.user_id === bk.customer_id ? first(bk.customer_name) : bk.companion_name;
  const other = ck.user_id === bk.customer_id ? bk.companion_name : first(bk.customer_name);
  return { ck, bk, self, other };
}

// ---------------- Gifts ----------------

export const gifts = new Hono<AppEnv>();

gifts.post('/', async (c) => {
  const u = c.get('user');
  const { amount, to, message } = await c.req.json<{ amount: number; to: string; message?: string }>();
  if (![50, 100, 150].includes(amount)) fail(400, 'Choose €50, €100 or €150.');
  if (!to?.trim()) fail(400, 'Add your friend’s name or email.');
  const code = 'ZM-' + digits(4) + '-' + digits(4);
  const id = newId('g');
  const paidNow = !stripeOn(c.env); // without Stripe, gifts are free test credit
  // Valid until the end of the third year after the year it was bought (the statutory limitation period; shorter
  // validity in terms and conditions is generally not allowed in Germany).
  const expires = Math.floor(Date.UTC(new Date().getUTCFullYear() + 3, 11, 31, 22, 59, 59) / 1000);
  await c.env.DB.prepare('INSERT INTO gifts (id, sender_id, recipient, amount, message, code, expires_at, paid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, u.id, to.trim().slice(0, 120), amount * 100, (message ?? '').slice(0, 140), code, expires, paidNow ? 1 : 0).run();
  if (paidNow) {
    await inBackground(c.executionCtx, () => sendGiftInvoice(c.env, id));
    return c.json({ id, code, amount }, 201);
  }
  try {
    const s = await createCheckout(c.env, { amount: amount * 100, name: `ZeitMit gift for ${to.trim().slice(0, 40)}`, ref: id, kind: 'gift', origin: new URL(c.req.url).origin, email: u.email });
    await c.env.DB.prepare('UPDATE gifts SET payment_ref = ? WHERE id = ?').bind(s.id, id).run();
    return c.json({ id, amount, checkoutUrl: s.url }, 201);
  } catch (e) {
    console.error('Gift checkout failed', e);
    await c.env.DB.prepare('DELETE FROM gifts WHERE id = ?').bind(id).run();
    fail(409, 'The payment couldn’t start. Please try again in a moment.');
  }
});

/** After Stripe Checkout: reveals the gift code once the payment went through. */
gifts.post('/:id/confirm-payment', async (c) => {
  const g = await c.env.DB.prepare('SELECT id, code, amount, paid, payment_ref FROM gifts WHERE id = ? AND sender_id = ?').bind(c.req.param('id'), c.get('user').id)
    .first<{ id: string; code: string; amount: number; paid: number; payment_ref: string | null }>();
  if (!g) fail(404, 'Gift not found.');
  if (!g!.paid) {
    const s = g!.payment_ref && stripeOn(c.env) ? await getSession(c.env, g!.payment_ref) : null;
    if (s?.payment_status !== 'paid') return c.json({ paid: false }, 402);
    await c.env.DB.prepare('UPDATE gifts SET paid = 1 WHERE id = ?').bind(g!.id).run();
    await inBackground(c.executionCtx, () => sendGiftInvoice(c.env, g!.id));
  }
  return c.json({ paid: true, code: g!.code, amount: g!.amount / 100 });
});

/** Redeem a gift code into account credit (used automatically on the next bookings). */
gifts.post('/redeem', async (c) => {
  const u = c.get('user');
  const { code } = await c.req.json<{ code?: string }>();
  const norm = (code ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const g = await c.env.DB.prepare('SELECT id, sender_id, amount, redeemed_by, expires_at, paid FROM gifts WHERE code = ?').bind(norm)
    .first<{ id: string; sender_id: string; amount: number; redeemed_by: string | null; expires_at: number; paid: number }>();
  if (!g || !g.paid) fail(404, 'That gift code doesn’t exist. Check the spelling.');
  if (g!.redeemed_by) fail(409, 'This gift code was already used.');
  if (g!.expires_at < now()) fail(409, 'This gift code has expired.');
  if (g!.sender_id === u.id) fail(400, 'You can’t redeem a gift you sent. Share the code with your friend.');
  const res = await c.env.DB.prepare('UPDATE gifts SET redeemed_by = ?, redeemed_at = unixepoch() WHERE id = ? AND redeemed_by IS NULL').bind(u.id, g!.id).run();
  if (!res.meta.changes) fail(409, 'This gift code was already used.');
  await c.env.DB.prepare('UPDATE users SET credit = credit + ? WHERE id = ?').bind(g!.amount, u.id).run();
  const bal = await c.env.DB.prepare('SELECT credit FROM users WHERE id = ?').bind(u.id).first<{ credit: number }>();
  return c.json({ added: g!.amount, credit: bal?.credit ?? g!.amount });
});
