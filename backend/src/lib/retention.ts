// How long ZeitMit keeps data (the privacy policy lists the same periods). Runs with the hourly clean-up.
import type { Env } from '../types';
import { encryptionOn, isEncrypted, seal } from './crypto';
import { makeUrgent } from './tickets';
import { now } from './util';

const DAY = 86400;
export const KEEP = {
  notifications: 90 * DAY,
  messages: 365 * DAY,
  clientErrors: 30 * DAY,
  /** Check-in locations, after the meet-up ended (30 days when an SOS or alert is being handled). */
  checkinLocation: 7 * DAY,
  checkinLocationAlert: 30 * DAY,
  /** SOS records (who, when, whether the contact was emailed, the outcome): a year, for the admin panel's counts. */
  sosEvents: 365 * DAY,
  /** Closed support requests and resolved reports: the statutory limitation period. */
  closedCases: 3 * 365 * DAY,
  /** Deletion requests turn urgent when this little of the month is left. */
  deletionWarn: 23 * DAY,
};

export async function applyRetention(env: Env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notifications WHERE created_at < ?').bind(t - KEEP.notifications),
    env.DB.prepare('DELETE FROM messages WHERE created_at < ?').bind(t - KEEP.messages),
    env.DB.prepare('DELETE FROM client_errors WHERE created_at < ?').bind(t - KEEP.clientErrors),
    env.DB.prepare('DELETE FROM login_codes WHERE expires_at < ?').bind(t - DAY),
    env.DB.prepare(
      `UPDATE checkins SET last_lat = NULL, last_lng = NULL
       WHERE last_lat IS NOT NULL AND booking_id IN (SELECT id FROM bookings WHERE ends_at < CASE WHEN checkins.status IN ('sos', 'alerted') THEN ?2 ELSE ?1 END)`,
    ).bind(t - KEEP.checkinLocation, t - KEEP.checkinLocationAlert),
    // An SOS's location goes after 30 days like a check-in's after an alert; the record itself after a year.
    env.DB.prepare('UPDATE sos_events SET lat = NULL, lng = NULL WHERE lat IS NOT NULL AND created_at < ?').bind(t - KEEP.checkinLocationAlert),
    env.DB.prepare('DELETE FROM sos_events WHERE created_at < ?').bind(t - KEEP.sosEvents),
    env.DB.prepare("DELETE FROM tickets WHERE status = 'resolved' AND resolved_at IS NOT NULL AND resolved_at < ?").bind(t - KEEP.closedCases),
    env.DB.prepare("DELETE FROM reports WHERE status = 'resolved' AND created_at < ?").bind(t - KEEP.closedCases),
  ]);
}

/**
 * Deletion requests that have waited 23 days without being carried out: their ticket becomes urgent, so the month the
 * law allows isn't missed.
 */
export async function escalateDeletions(env: Env) {
  const due = await env.DB.prepare(
    `SELECT t.id FROM tickets t JOIN users u ON u.id = t.requester_id
     WHERE t.source = 'deletion' AND t.status <> 'resolved' AND t.priority <> 'urgent' AND u.delete_requested_at < ?`,
  ).bind(now() - KEEP.deletionWarn).all<{ id: string }>();
  for (const r of due.results) await makeUrgent(env, r.id, 'An account deletion request is due within a week (GDPR: one month).');
}

/** Bank details stored before encryption existed: encrypted, 50 at a time. */
export async function encryptLegacyIbans(env: Env) {
  if (!encryptionOn(env)) return;
  const accounts = await env.DB.prepare("SELECT user_id, iban FROM payout_accounts WHERE iban <> '' AND iban NOT LIKE 'enc:v1:%' LIMIT 50").all<{ user_id: string; iban: string }>();
  const payouts = await env.DB.prepare("SELECT id, iban FROM payouts WHERE iban <> '' AND iban NOT LIKE 'enc:v1:%' LIMIT 50").all<{ id: string; iban: string }>();
  const stmts = [
    ...(await Promise.all(accounts.results.filter((a) => !isEncrypted(a.iban)).map(async (a) =>
      env.DB.prepare('UPDATE payout_accounts SET iban = ? WHERE user_id = ? AND iban = ?').bind(await seal(env, a.iban), a.user_id, a.iban)))),
    ...(await Promise.all(payouts.results.filter((p) => !isEncrypted(p.iban)).map(async (p) =>
      env.DB.prepare('UPDATE payouts SET iban = ? WHERE id = ? AND iban = ?').bind(await seal(env, p.iban), p.id, p.iban)))),
  ];
  if (stmts.length) await env.DB.batch(stmts);
}
