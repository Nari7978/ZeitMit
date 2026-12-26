// ID check records (migration 0030): instead of keeping ID photos, which are deleted right after the decision, ZeitMit
// keeps who checked, when, which kind of document it was and what the admin confirmed. Approving needs the document
// type and all four ticks, so every approval says what was actually checked.
import type { Env } from '../types';
import { fail, newId, parseJson } from './util';

export const DOC_TYPES = ['id-card', 'passport', 'residence-permit', 'driving-licence'] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const DOC_LABEL: Record<DocType, string> = { 'id-card': 'ID card', passport: 'Passport', 'residence-permit': 'Residence permit', 'driving-licence': 'Driving licence' };
/** What the admin confirms: the ID looks genuine, they are 18+, the name matches the account, the face matches. */
export const CHECKS = ['genuine', 'adult', 'name', 'face'] as const;
const CHECK_LABEL: Record<(typeof CHECKS)[number], string> = { genuine: 'genuine', adult: '18+', name: 'name matches', face: 'face matches' };

/** The admin's checklist from a decision's body. Approving needs a document type and all four ticks. */
export function checklist(b: { docType?: unknown; confirmed?: unknown }, decision: 'approve' | 'reject') {
  const docType = DOC_TYPES.includes(b.docType as DocType) ? (b.docType as DocType) : null;
  const confirmed = CHECKS.filter((k) => Array.isArray(b.confirmed) && b.confirmed.includes(k));
  if (decision === 'approve') {
    if (!docType) fail(400, 'Choose which document it is.');
    if (confirmed.length < CHECKS.length) fail(400, 'Tick all four checks before approving.');
  }
  return { docType, confirmed };
}

/** The statement that stores a decision (for the decision's batch). */
export const recordCheck = (env: Env, o: {
  userId: string; kind: 'customer' | 'companion'; decision: 'approve' | 'reject'; docType: DocType | null; confirmed: string[]; reason?: string | null; by: string;
}) => env.DB.prepare('INSERT INTO id_checks (id, user_id, kind, decision, doc_type, confirmed, reason, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(newId('idc'), o.userId, o.kind, o.decision === 'approve' ? 'approved' : 'rejected', o.docType, JSON.stringify(o.confirmed), o.reason ?? null, o.by);

export type CheckRow = {
  kind: 'customer' | 'companion'; decision: 'approved' | 'rejected'; doc_type: DocType | null; confirmed: string; reason: string | null;
  created_at: number; checker_name: string | null; checker_email: string | null;
};
/** SELECT for a person's records, newest first, with the name of who checked (`?` = the user's id). */
export const CHECKS_SQL = `SELECT k.kind, k.decision, k.doc_type, k.confirmed, k.reason, k.created_at, cu.name AS checker_name, cu.email AS checker_email
  FROM id_checks k LEFT JOIN users cu ON cu.id = k.checked_by WHERE k.user_id = ? ORDER BY k.created_at DESC, k.rowid DESC`;

/** A record for the admin panel. */
export function toCheck(r: CheckRow) {
  const confirmed = parseJson<string[]>(r.confirmed, []).filter((k): k is (typeof CHECKS)[number] => (CHECKS as readonly string[]).includes(k));
  return {
    kind: r.kind, decision: r.decision, at: r.created_at, reason: r.reason,
    docType: r.doc_type, document: r.doc_type ? DOC_LABEL[r.doc_type] : null,
    confirmed, confirmedText: confirmed.map((k) => CHECK_LABEL[k]).join(' · '),
    // The admin's name, else their email; none when that account has been deleted since.
    by: r.checker_name?.trim() || r.checker_email || null,
  };
}
