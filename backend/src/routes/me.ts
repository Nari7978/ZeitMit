import { Hono } from 'hono';
import { openTicket, reportPriority, ticketNo } from '../lib/tickets';
import type { AppEnv } from '../types';
import { LANGUAGES } from '../types';
import { berlinWhen, CONTACT_MSG, euros, fail, hasContactDetails, now, parseJson } from '../lib/util';
import { validTz } from '../lib/time';
import { signedPhotoUrl } from '../lib/photoLinks';
import { slotsChanged } from '../lib/live';
import { owesPayout } from './payouts';
import { signSession } from '../lib/auth';

export type Prefs = {
  pushMessages: boolean; pushBookings: boolean; emailUpdates: boolean; marketing: boolean;
  showOnline: boolean; readReceipts: boolean; discoveryPref: 'any' | 'w' | 'm' | 'nb'; discoveryMaxRate: number;
};
export const DEFAULT_PREFS: Prefs = {
  pushMessages: true, pushBookings: true, emailUpdates: true, marketing: false,
  showOnline: true, readReceipts: true, discoveryPref: 'any', discoveryMaxRate: 60,
};

export const me = new Hono<AppEnv>();

/**
 * A two-minute ticket for opening a live connection (chat, calls, live updates). WebSockets can't send headers, so the
 * app puts this short-lived ticket in the URL instead of its 30-day session token.
 */
me.post('/ws-ticket', async (c) => {
  const u = c.get('user');
  return c.json({ ticket: await signSession({ id: u.id, email: u.email, role: u.role }, c.env.JWT_SECRET, { scope: 'ws', ttl: 120 }) });
});

me.get('/', async (c) => {
  const u = c.get('user');
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.bio, u.role, u.age_confirmed, u.created_at, u.avatar_id, u.credit, u.prefs, u.language, u.ui_lang AS uiLang, u.timezone, u.id_status, u.id_note,
            u.gender, u.age, u.languages, u.interests, u.verified_photo_id, c.status AS companion_status
     FROM users u LEFT JOIN companions c ON c.user_id = u.id WHERE u.id = ?`,
  ).bind(u.id).first<Record<string, unknown> & { avatar_id: string | null; verified_photo_id: string | null; prefs: string; companion_status: string | null; languages: string; interests: string }>();
  const saved = await c.env.DB.prepare('SELECT companion_id FROM saved WHERE user_id = ? ORDER BY created_at').bind(u.id).all<{ companion_id: string }>();
  const { verified_photo_id: face, ...rest } = row ?? { verified_photo_id: null };
  return c.json({
    ...rest,
    avatarUrl: row?.avatar_id ? `/photos/${row.avatar_id}` : null,
    // The selfie from the ID check that companions they book see (customers verified from app 1.3.15 on).
    verifiedPhotoUrl: face ? await signedPhotoUrl(c.env, face) : null,
    // The gender filter ("Show me") stays on the phone (it can reveal something sensitive, Art. 9 GDPR); older apps
    // read it from here, so it's always "any".
    prefs: { ...DEFAULT_PREFS, ...parseJson<Partial<Prefs>>(row?.prefs, {}), discoveryPref: 'any' },
    companionStatus: row?.companion_status ?? 'none',
    idStatus: row?.id_status ?? 'none',
    idNote: row?.id_note ?? null,
    languages: parseJson<string[]>(row?.languages, []),
    interests: parseJson<string[]>(row?.interests, []),
    saved: saved.results.map((r) => r.companion_id),
  });
});

/**
 * ID check before the first booking: a photo of the ID document and a selfie. From app 1.3.15 the selfie shows just
 * the face (photo kind 'face'): once approved it's kept as the verified photo that companions they book see. Older apps
 * send a selfie holding the ID (kind 'id'). Everything stays private (admins only); the document, and a selfie holding
 * it, are deleted after the decision.
 */
me.post('/verification', async (c) => {
  const u = c.get('user');
  const { idPhotoId, selfiePhotoId } = await c.req.json<{ idPhotoId?: string; selfiePhotoId?: string }>();
  const cur = await c.env.DB.prepare('SELECT id_status, id_doc_photo_id, id_selfie_photo_id FROM users WHERE id = ?').bind(u.id)
    .first<{ id_status: string; id_doc_photo_id: string | null; id_selfie_photo_id: string | null }>();
  if (cur?.id_status === 'approved') fail(409, 'Your ID is already verified.');
  if (!idPhotoId || !selfiePhotoId || idPhotoId === selfiePhotoId) fail(400, 'Add a photo of your ID and a selfie.');
  const owned = await c.env.DB.prepare('SELECT id, kind FROM photos WHERE id IN (?, ?) AND owner_id = ?')
    .bind(idPhotoId, selfiePhotoId, u.id).all<{ id: string; kind: string }>();
  const kindOf = new Map(owned.results.map((p) => [p.id, p.kind]));
  if (kindOf.get(idPhotoId!) !== 'id' || !['id', 'face'].includes(kindOf.get(selfiePhotoId!) ?? '')) fail(400, 'Upload the photos again, please.');
  // Replace an earlier submission (e.g. after a rejection).
  const old = [cur?.id_doc_photo_id, cur?.id_selfie_photo_id].filter((x): x is string => !!x && x !== idPhotoId && x !== selfiePhotoId);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET id_status = 'pending', id_doc_photo_id = ?, id_selfie_photo_id = ?, id_submitted_at = unixepoch(), id_note = NULL WHERE id = ?")
      .bind(idPhotoId, selfiePhotoId, u.id),
    ...old.map((id) => c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ?').bind(id, u.id)),
  ]);
  return c.json({ idStatus: 'pending' });
});

/** Personal details, 18+ confirmation and the Expo push token. */
me.patch('/', async (c) => {
  const u = c.get('user');
  const b = await c.req.json<{
    name?: string; bio?: string; ageConfirmed?: boolean; pushToken?: string | null; pushCalls?: boolean; prefs?: Partial<Prefs>; language?: 'auto' | 'en' | 'de'; uiLanguage?: 'en' | 'de'; timezone?: string;
    gender?: 'w' | 'm' | 'nb' | null; age?: number | null; languages?: string[]; interests?: string[];
  }>();
  if (b.language !== undefined && !['auto', 'en', 'de'].includes(b.language)) fail(400, 'Unknown language.');
  if (b.uiLanguage !== undefined && !['en', 'de'].includes(b.uiLanguage)) fail(400, 'Unknown language.');
  if (b.timezone !== undefined && !validTz(b.timezone)) fail(400, 'Unknown time zone.');
  if (b.prefs) {
    const cur = await c.env.DB.prepare('SELECT prefs FROM users WHERE id = ?').bind(u.id).first<{ prefs: string }>();
    const merged = { ...DEFAULT_PREFS, ...parseJson<Partial<Prefs>>(cur?.prefs, {}) } as Record<string, unknown>;
    for (const [k, v] of Object.entries(b.prefs)) {
      if (!(k in DEFAULT_PREFS) || k === 'discoveryPref') continue; // kept on the phone, never here
      if (typeof v !== typeof (DEFAULT_PREFS as Record<string, unknown>)[k]) fail(400, `Invalid value for ${k}.`);
      merged[k] = v;
    }
    delete merged.discoveryPref;
    await c.env.DB.prepare('UPDATE users SET prefs = ? WHERE id = ?').bind(JSON.stringify(merged), u.id).run();
  }
  if (b.language) await c.env.DB.prepare('UPDATE users SET language = ? WHERE id = ?').bind(b.language, u.id).run();
  // The language the app shows (for emails when the setting follows the phone).
  if (b.uiLanguage) await c.env.DB.prepare('UPDATE users SET ui_lang = ? WHERE id = ?').bind(b.uiLanguage, u.id).run();
  // The phone's time zone: times in this person's notifications and emails are shown in it.
  if (b.timezone) await c.env.DB.prepare('UPDATE users SET timezone = ? WHERE id = ?').bind(b.timezone, u.id).run();
  if (b.name !== undefined && !b.name.trim()) fail(400, 'Name can’t be empty.');
  if (b.name && b.name.length > 60) fail(400, 'Name is too long.');
  if (b.bio && b.bio.length > 400) fail(400, 'About is too long.');
  if (hasContactDetails(b.bio ?? '') || hasContactDetails(b.name ?? '')) fail(400, CONTACT_MSG);
  // Profile details companions see when you book them (all optional).
  if (b.gender !== undefined && b.gender !== null && !['w', 'm', 'nb'].includes(b.gender)) fail(400, 'Pick one of the options.');
  if (b.age !== undefined && b.age !== null && (!Number.isInteger(b.age) || b.age < 18 || b.age > 99)) fail(400, 'Enter an age between 18 and 99.');
  if (b.languages !== undefined && (!Array.isArray(b.languages) || b.languages.length > LANGUAGES.length || b.languages.some((l) => !LANGUAGES.includes(l)))) fail(400, 'Pick languages from the list.');
  if (b.interests !== undefined && (!Array.isArray(b.interests) || b.interests.length > 12 || b.interests.some((i) => typeof i !== 'string' || !i.trim() || i.length > 30 || hasContactDetails(i)))) {
    fail(400, 'Pick up to 12 interests.');
  }
  if (b.gender !== undefined || b.age !== undefined || b.languages !== undefined || b.interests !== undefined) {
    await c.env.DB.prepare(
      `UPDATE users SET gender = CASE WHEN ?1 THEN ?2 ELSE gender END, age = CASE WHEN ?3 THEN ?4 ELSE age END,
         languages = COALESCE(?5, languages), interests = COALESCE(?6, interests) WHERE id = ?7`,
    ).bind(
      b.gender !== undefined ? 1 : 0, b.gender ?? null, b.age !== undefined ? 1 : 0, b.age ?? null,
      b.languages ? JSON.stringify([...new Set(b.languages)]) : null, b.interests ? JSON.stringify([...new Set(b.interests.map((i) => i.trim()))]) : null, u.id,
    ).run();
  }
  await c.env.DB.prepare(
    `UPDATE users SET name = COALESCE(?, name), bio = COALESCE(?, bio),
       age_confirmed = CASE WHEN ? THEN 1 ELSE age_confirmed END,
       push_token = CASE WHEN ? THEN ? ELSE push_token END,
       push_calls = CASE WHEN ? THEN ? ELSE push_calls END WHERE id = ?`,
    // `pushCalls`: this phone's app rings incoming video dates full screen by itself (Android 1.3.8+); sent with the token.
  ).bind(b.name?.trim() ?? null, b.bio ?? null, b.ageConfirmed ? 1 : 0, b.pushToken !== undefined ? 1 : 0, b.pushToken ?? null,
    b.pushToken !== undefined ? 1 : 0, b.pushCalls === true && !!b.pushToken ? 1 : 0, u.id).run();
  // A phone that can't ring by itself any more (notifications off, logged out, an app without the ringer): Free now
  // goes off, so no customer's request waits on a phone that can't ring full screen.
  if (b.pushToken !== undefined && !(b.pushCalls === true && b.pushToken)) {
    const off = await c.env.DB.prepare('UPDATE companions SET free_now_until = NULL WHERE user_id = ? AND free_now_until > unixepoch()').bind(u.id).run();
    if (off.meta.changes) void slotsChanged(c.env, u.id, c.executionCtx);
  }
  return c.json({ ok: true });
});

/** GDPR deletion request: suspends now; the record is anonymised by an admin within 30 days. */
me.delete('/', async (c) => {
  const u = c.get('user');
  const active = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM bookings WHERE (customer_id = ? OR companion_id = ?) AND status IN ('pending', 'confirmed')",
  ).bind(u.id, u.id).first<{ n: number }>();
  if (active && active.n > 0) fail(409, 'Complete or cancel your active bookings first.');
  const owed = await owesPayout(c.env, u.id);
  if (owed.owed) fail(409, `You still have ${euros(owed.available + owed.pending + owed.requested)} in earnings. Withdraw them under Payouts first, or contact support.`);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET delete_requested_at = unixepoch() WHERE id = ? AND delete_requested_at IS NULL').bind(u.id),
    c.env.DB.prepare("UPDATE users SET suspended = 1, push_token = NULL, id_doc_photo_id = NULL, id_selfie_photo_id = NULL, verified_photo_id = NULL, id_status = CASE id_status WHEN 'pending' THEN 'none' ELSE id_status END WHERE id = ?").bind(u.id),
    // The ID check's photos and the verified photo go now ("I'm here" selfies follow their own week: cleanArrivals).
    c.env.DB.prepare("DELETE FROM photos WHERE owner_id = ? AND kind IN ('id', 'face')").bind(u.id),
  ]);
  // The team gets a ticket with the date it's due (one month), so the request can't be forgotten; it turns urgent
  // a week before (lib/retention.ts escalateDeletions).
  const due = berlinWhen(now() + 30 * 86400).day;
  await openTicket(c.env, {
    category: 'account', priority: 'high', subject: `Account deletion request · erase by ${due}`, source: 'deletion', sourceRef: u.id,
    requesterId: u.id, requesterEmail: u.email,
    system: `${u.email} deleted their account in the app. It is hidden and their ID photos and verified photo are gone. Erase the rest under Users → their page → Delete account by ${due} (GDPR: within one month). Invoices are kept.`,
  }, c.executionCtx);
  return c.json({ ok: true });
});

me.put('/saved/:cid', async (c) => {
  await c.env.DB.prepare('INSERT OR IGNORE INTO saved (user_id, companion_id) VALUES (?, ?)').bind(c.get('user').id, c.req.param('cid')).run();
  return c.json({ ok: true });
});

me.delete('/saved/:cid', async (c) => {
  await c.env.DB.prepare('DELETE FROM saved WHERE user_id = ? AND companion_id = ?').bind(c.get('user').id, c.req.param('cid')).run();
  return c.json({ ok: true });
});

me.get('/notifications', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, icon, tone, title, body, go, read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .bind(c.get('user').id)
    .all();
  return c.json(r.results);
});

me.post('/notifications/read', async (c) => {
  const { ids } = await c.req.json<{ ids?: string[] }>();
  const uid = c.get('user').id;
  if (ids?.length) {
    const stmt = c.env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?');
    await c.env.DB.batch(ids.slice(0, 100).map((id) => stmt.bind(uid, id)));
  } else {
    await c.env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').bind(uid).run();
  }
  return c.json({ ok: true });
});

me.post('/reports', async (c) => {
  const { targetId, reason } = await c.req.json<{ targetId?: string; reason?: string }>();
  if (!targetId || !reason) fail(400, 'Choose what’s wrong.');
  const target = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
  if (!target) fail(404, 'That account doesn’t exist any more.');
  const id = 'rep_' + crypto.randomUUID();
  const why = reason!.slice(0, 200);
  await c.env.DB.prepare('INSERT INTO reports (id, reporter_id, target_id, reason) VALUES (?, ?, ?, ?)').bind(id, c.get('user').id, targetId, why).run();
  // A ticket for the team (support desk), and the reporter hears back in the app.
  const tk = await openTicket(c.env, {
    category: 'report', priority: reportPriority(why), subject: `Report: ${why}`, source: 'report', sourceRef: id,
    requesterId: c.get('user').id, aboutId: targetId, system: `Reported in the app: ${why}.`, ack: true,
  }, c.executionCtx);
  return c.json({ ok: true, ticket: ticketNo(tk.number), ticketId: tk.id });
});

me.get('/blocks', async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT b.blocked_id AS id, COALESCE(cp.display_name, NULLIF(u.name, ''), 'ZeitMit member') AS name
     FROM blocks b JOIN users u ON u.id = b.blocked_id LEFT JOIN companions cp ON cp.user_id = b.blocked_id WHERE b.user_id = ?`,
  ).bind(c.get('user').id).all();
  return c.json(r.results);
});

me.delete('/blocks/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').bind(c.get('user').id, c.req.param('id')).run();
  return c.json({ ok: true });
});

me.post('/blocks', async (c) => {
  const { targetId } = await c.req.json<{ targetId?: string }>();
  if (!targetId) fail(400, 'Missing user.');
  await c.env.DB.prepare('INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)').bind(c.get('user').id, targetId).run();
  return c.json({ ok: true });
});
