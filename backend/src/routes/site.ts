// The website's contact form and launch waitlist. No login.
//  * POST /site/contact: stored, then emailed to the team (ADMIN_EMAILS) with Reply-To set to the sender, so a reply
//    goes straight back to them. Safety messages also push to admins signed in on the app.
//  * POST /site/waitlist: double opt-in. The address is stored as unconfirmed and gets a confirmation link; only
//    confirmed addresses are on the list. The link opens a page with a button, so mail scanners that open links
//    can't confirm for someone.
// A hidden form field catches bots (they get "ok", nothing is stored). Each sender (hashed IP) has an hourly limit.
// Everything is listed in the admin panel under Website (siteAdmin below).
import { Hono, type Context } from 'hono';
import { openTicket, setStatus, websiteTicket, type TicketRow } from '../lib/tickets';
import type { AppEnv, Env } from '../types';
import { alertAdmins, sendEmail } from '../lib/notify';
import { fail, newId, now, sha256 } from '../lib/util';
import { pickLang } from '../livePage';

export const site = new Hono<AppEnv>();
export const siteAdmin = new Hono<AppEnv>();

const TOPICS: Record<string, string> = { customers: 'Customer', companions: 'Companion', safety: 'Safety', press: 'Press', partners: 'Partnerships', deletion: 'Account deletion' };
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Per sender and hour. */
const LIMIT = { contact: 5, waitlist: 10 } as const;
/** A confirmation email goes to the same address at most this often (seconds). */
const RESEND_GAP = 600;

type Body = Record<string, unknown>;
type Lang = 'de' | 'en';
export const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
export const langOf = (v: unknown): Lang => (v === 'en' ? 'en' : 'de');
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, '0')).join('');
export const teamEmails = (env: Env) => (env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export async function readBody(c: Context<AppEnv>) {
  const b = await c.req.json<Body>().catch(() => null);
  if (!b || typeof b !== 'object') fail(400, 'Invalid JSON body.');
  return b as Body;
}

/** The sender, for the hourly limit: their IP, hashed with a secret so it can't be turned back into the address. */
export const senderOf = (c: Context<AppEnv>) =>
  sha256(`${c.req.header('CF-Connecting-IP') ?? c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ?? 'local'}|${c.env.JWT_SECRET}`);

async function overLimit(env: Env, ipHash: string, kind: keyof typeof LIMIT) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM site_messages WHERE ip_hash = ? AND kind = ? AND created_at > ?')
    .bind(ipHash, kind, now() - 3600).first<{ n: number }>();
  return (r?.n ?? 0) >= LIMIT[kind];
}

site.post('/contact', async (c) => {
  const b = await readBody(c);
  if (text(b.website, 200)) return c.json({ ok: true });
  const name = oneLine(text(b.name, 100));
  const email = text(b.email, 200).toLowerCase();
  const message = text(b.message, 5000);
  const topicIn = text(b.topic, 20);
  const topic = TOPICS[topicIn] ? topicIn : 'customers';
  const lang = langOf(b.lang);
  if (!name) fail(400, 'Please enter your name.');
  if (!EMAIL.test(email)) fail(400, 'Please enter a valid email address.');
  if (message.length < 2) fail(400, 'Please write a message.');
  const agreed = b.consent === true || (typeof b.consent === 'string' && ['on', 'true', 'yes', '1'].includes(b.consent.toLowerCase()));
  if (!agreed) fail(400, 'Please agree to the privacy notice.');
  const ipHash = await senderOf(c);
  if (await overLimit(c.env, ipHash, 'contact')) fail(429, 'Too many messages. Please try again in an hour.');

  const msgId = newId('msg');
  await c.env.DB.prepare("INSERT INTO site_messages (id, kind, status, topic, name, email, message, lang, ip_hash) VALUES (?, 'contact', 'new', ?, ?, ?, ?, ?, ?)")
    .bind(msgId, topic, name, email, message, lang, ipHash).run();
  await openTicket(c.env, websiteTicket({ id: msgId, topic, name, email, message, lang }));
  const subject = `Website · ${TOPICS[topic]}: ${name}`;
  const body = `${name} <${email}> wrote with the contact form on the website (topic: ${TOPICS[topic]}, language: ${lang.toUpperCase()}).\n\n`
    + `${message}\n\n— Reply to this email to answer ${name}, or answer under Tickets in the admin panel.`;
  const send = topic === 'safety'
    ? alertAdmins(c.env, subject, body, { icon: 'shield-alert', tone: 'error' }, { replyTo: email })
    : Promise.all(teamEmails(c.env).map((to) => sendEmail(c.env, to, subject, body, { replyTo: email }).catch(() => false)));
  c.executionCtx.waitUntil(send.catch(() => undefined));
  return c.json({ ok: true });
});

const CONFIRM_MAIL = {
  de: {
    subject: 'Bitte bestätige deine Anmeldung zur ZeitMit-Warteliste',
    text: (link: string) => `Hallo!\n\nDu hast dich mit dieser E-Mail-Adresse für die ZeitMit-Warteliste angemeldet. Bitte bestätige das über diesen Link:\n\n${link}\n\n`
      + 'Danach schreiben wir dir einmal, sobald ZeitMit für dich bereit ist. Warst du das nicht? Dann ignorier diese E-Mail einfach: Ohne Bestätigung löschen wir die Adresse nach 30 Tagen.\n\nDein ZeitMit-Team',
  },
  en: {
    subject: 'Please confirm your spot on the ZeitMit waitlist',
    text: (link: string) => `Hi!\n\nThis email address was signed up for the ZeitMit waitlist. Please confirm with this link:\n\n${link}\n\n`
      + 'After that we’ll email you once, when ZeitMit is ready for you. Wasn’t you? Just ignore this email: without confirmation we delete the address after 30 days.\n\nThe ZeitMit team',
  },
};

site.post('/waitlist', async (c) => {
  const b = await readBody(c);
  if (text(b.website, 200)) return c.json({ ok: true });
  const email = text(b.email, 200).toLowerCase();
  const lang = langOf(b.lang);
  if (!EMAIL.test(email)) fail(400, 'Please enter a valid email address.');
  const ipHash = await senderOf(c);
  if (await overLimit(c.env, ipHash, 'waitlist')) fail(429, 'Too many tries. Please try again in an hour.');

  const row = await c.env.DB.prepare("SELECT id, status, sent_at FROM site_messages WHERE kind = 'waitlist' AND email = ?")
    .bind(email).first<{ id: string; status: string; sent_at: number | null }>();
  // Already on the list, or a link went out a moment ago: nothing new (the answer is the same, so nobody learns who's on it).
  if (row && (row.status === 'confirmed' || (row.sent_at ?? 0) > now() - RESEND_GAP)) return c.json({ ok: true });
  const token = randomToken();
  const tokenHash = await sha256(token);
  if (row) {
    await c.env.DB.prepare('UPDATE site_messages SET token_hash = ?, sent_at = ?, lang = ? WHERE id = ?').bind(tokenHash, now(), lang, row.id).run();
  } else {
    await c.env.DB.prepare("INSERT OR IGNORE INTO site_messages (id, kind, status, email, lang, ip_hash, token_hash, sent_at) VALUES (?, 'waitlist', 'unconfirmed', ?, ?, ?, ?, ?)")
      .bind(newId('wl'), email, lang, ipHash, tokenHash, now()).run();
  }
  const link = `${new URL(c.req.url).origin}/site/confirm/${token}`;
  c.executionCtx.waitUntil(sendEmail(c.env, email, CONFIRM_MAIL[lang].subject, CONFIRM_MAIL[lang].text(link)).catch(() => false));
  return c.json({ ok: true });
});

const PAGE = {
  de: {
    ask: ['Anmeldung bestätigen', 'Bestätige, dass wir dir einmal schreiben dürfen, sobald ZeitMit für dich bereit ist.', 'Ja, bestätigen'],
    done: ['Danke, du bist auf der Warteliste!', 'Wir schreiben dir, sobald ZeitMit für dich bereit ist.'],
    gone: ['Dieser Link gilt nicht mehr', 'Vielleicht hast du schon bestätigt. Sonst melde dich auf der Website einfach noch einmal an.'],
    back: 'Zur Website',
  },
  en: {
    ask: ['Confirm your signup', 'Confirm that we may email you once, when ZeitMit is ready for you.', 'Yes, confirm'],
    done: ['Thanks, you’re on the waitlist!', 'We’ll email you when ZeitMit is ready for you.'],
    gone: ['This link no longer works', 'Maybe you’ve already confirmed. Otherwise just sign up again on the website.'],
    back: 'Back to the website',
  },
};

const page = (env: Env, lang: Lang, title: string, line: string, extra = '') => `<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · ZeitMit</title>
<body style="font-family:system-ui,sans-serif;background:#FFE94D;color:#111;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box">
<main style="background:#fff;border:3px solid #111;border-radius:24px;box-shadow:6px 6px 0 #111;padding:32px;max-width:440px;width:100%;box-sizing:border-box">
<p style="font-weight:800;font-size:22px;margin:0 0 18px">zeitmit<span style="color:#FF4F8B">!</span></p>
<h1 style="font-size:26px;line-height:1.15;margin:0 0 10px">${title}</h1><p style="font-size:17px;line-height:1.45;margin:0">${line}</p>${extra}
${env.SITE_URL ? `<p style="margin:22px 0 0"><a href="${env.SITE_URL}${lang === 'en' ? '/en/' : '/'}" style="color:#111;font-weight:700">${PAGE[lang].back}</a></p>` : ''}
</main></body></html>`;

async function pending(env: Env, token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  return env.DB.prepare("SELECT id, lang FROM site_messages WHERE token_hash = ? AND kind = 'waitlist' AND status = 'unconfirmed'")
    .bind(await sha256(token)).first<{ id: string; lang: string }>();
}

site.get('/confirm/:token', async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  const row = await pending(c.env, c.req.param('token'));
  if (!row) { const l = pickLang(c.req.header('Accept-Language')); return c.html(page(c.env, l, PAGE[l].gone[0], PAGE[l].gone[1]), 404); }
  const l = langOf(row.lang);
  const [title, line, button] = PAGE[l].ask;
  return c.html(page(c.env, l, title, line, `<form method="post" style="margin:22px 0 0"><button type="submit" style="font:inherit;font-weight:700;font-size:17px;background:#111;color:#fff;border:0;border-radius:999px;padding:14px 24px;cursor:pointer;box-shadow:4px 4px 0 #FF4F8B">${button}</button></form>`));
});

site.post('/confirm/:token', async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  const row = await pending(c.env, c.req.param('token'));
  if (!row) { const l = pickLang(c.req.header('Accept-Language')); return c.html(page(c.env, l, PAGE[l].gone[0], PAGE[l].gone[1]), 404); }
  await c.env.DB.prepare("UPDATE site_messages SET status = 'confirmed', confirmed_at = ?, token_hash = NULL WHERE id = ?").bind(now(), row.id).run();
  const l = langOf(row.lang);
  return c.html(page(c.env, l, PAGE[l].done[0], PAGE[l].done[1]));
});

/** Runs from the cron about once an hour: forgets sender hashes after a day and deletes what's past its time. */
export async function cleanSiteMessages(env: Env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE site_messages SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?').bind(t - 86400),
    env.DB.prepare("DELETE FROM site_messages WHERE kind = 'contact' AND created_at < ?").bind(t - 365 * 86400),
    // Their tickets go with them: the website promises messages are deleted after 12 months.
    env.DB.prepare("DELETE FROM tickets WHERE source = 'website' AND created_at < ?").bind(t - 365 * 86400),
    env.DB.prepare("DELETE FROM site_messages WHERE kind = 'waitlist' AND status = 'unconfirmed' AND created_at < ?").bind(t - 30 * 86400),
  ]);
}

// Admin panel → Website (mounted under /admin/site, behind the admin check)
type Row = { id: string; kind: string; status: string; topic: string | null; name: string | null; email: string; message: string | null; lang: string; created_at: number; confirmed_at: number | null };

siteAdmin.get('/', async (c) => {
  const kind = c.req.query('kind') === 'waitlist' ? 'waitlist' : 'contact';
  const show = c.req.query('show');
  const where = kind === 'contact' ? (show === 'all' ? "kind = 'contact'" : "kind = 'contact' AND status = 'new'")
    : show === 'unconfirmed' ? "kind = 'waitlist' AND status = 'unconfirmed'" : "kind = 'waitlist' AND status = 'confirmed'";
  const [rows, counts] = await Promise.all([
    c.env.DB.prepare(`SELECT id, kind, status, topic, name, email, message, lang, created_at, confirmed_at FROM site_messages WHERE ${where} ORDER BY created_at DESC LIMIT 500`).all<Row>(),
    c.env.DB.prepare('SELECT kind, status, COUNT(*) AS n FROM site_messages GROUP BY kind, status').all<{ kind: string; status: string; n: number }>(),
  ]);
  const n = (k: string, s: string) => counts.results.find((x) => x.kind === k && x.status === s)?.n ?? 0;
  return c.json({
    rows: rows.results,
    counts: { new: n('contact', 'new'), done: n('contact', 'done'), confirmed: n('waitlist', 'confirmed'), unconfirmed: n('waitlist', 'unconfirmed') },
  });
});

siteAdmin.post('/:id/done', async (c) => {
  const res = await c.env.DB.prepare("UPDATE site_messages SET status = 'done' WHERE id = ? AND kind = 'contact'").bind(c.req.param('id')).run();
  if (!res.meta.changes) fail(404, 'Message not found.');
  // Its ticket is done too (a website visitor gets no closing message: they aren't in the app).
  const tk = await c.env.DB.prepare("SELECT * FROM tickets WHERE source = 'website' AND source_ref = ? AND status <> 'resolved'").bind(c.req.param('id')).first<TicketRow>();
  if (tk) await setStatus(c.env, tk, 'resolved', c.get('user').id, c.executionCtx);
  return c.json({ ok: true });
});

/** Deletes a message or a waitlist address for good (for example when someone asks to be removed). */
siteAdmin.delete('/:id', async (c) => {
  const res = await c.env.DB.prepare('DELETE FROM site_messages WHERE id = ?').bind(c.req.param('id')).run();
  if (!res.meta.changes) fail(404, 'Not found.');
  await c.env.DB.prepare("DELETE FROM tickets WHERE source = 'website' AND source_ref = ?").bind(c.req.param('id')).run();
  return c.json({ ok: true });
});
