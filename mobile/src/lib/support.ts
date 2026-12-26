// Help & support: requests to the ZeitMit team (backend/src/routes/tickets.ts, `support`). Each one has a number
// (ZT-1046), a status and the conversation with the team. The screens are in screens/Support*.tsx. When the team
// answers, the live connection says so ("support:<id>") and the open screens reload through `onSupportChange`.
import { api } from '../api';

export type SupportCategory = 'safety' | 'payment' | 'account' | 'other';
/** As the requester sees it: received → in review → answered (waiting for you) → resolved. */
export type SupportStatus = 'received' | 'in-review' | 'answered' | 'resolved';

export type SupportItem = {
  id: string; number: string; category: string; status: SupportStatus; subject: string;
  /** What opened it: `app` (written here), or a report, check-in or feedback answer (the server's subject). */
  source?: string;
  /** When the team replies by, while it's their turn. */
  replyBy: number | null;
  createdAt: number; updatedAt: number;
  last: { kind: string; body: string } | null;
  unread: boolean;
  rating: number | null;
};

export type SupportEvent = { id: string; kind: 'message' | 'reply' | 'auto'; body: string; at: number; mine: boolean };
export type SupportThread = Omit<SupportItem, 'last' | 'unread' | 'updatedAt'> & {
  canReply: boolean;
  booking: { act: string; startsAt: number } | null;
  events: SupportEvent[];
};

export const CATEGORY_LABEL: Record<string, string> = {
  safety: 'Safety', report: 'Safety report', feedback: 'Safety', payment: 'Payment', account: 'Account', website: 'Message', other: 'Question',
};
/** Subjects the server wrote (reports, check-ins, feedback) are translated; what people wrote themselves is shown as is. */
const SYSTEM_SOURCES = new Set(['report', 'not-same-person', 'feedback', 'checkin']);
export const ownWords = (source?: string) => !source || !SYSTEM_SOURCES.has(source);
/** "ZT-1046" with a non-breaking hyphen, so a ticket number never splits over two lines. */
export const keepNumbers = (s: string) => s.replace(/ZT-(\d+)/g, 'ZT\u2011$1');
export const STATUS_LABEL: Record<SupportStatus, string> = { received: 'Received', 'in-review': 'In review', answered: 'Answered', resolved: 'Resolved' };

export const listRequests = () => api<SupportItem[]>('GET', '/support/tickets');
export const getRequest = (id: string) => api<SupportThread>('GET', `/support/tickets/${id}`);
export const sendRequest = (b: { category: SupportCategory; message: string; bookingId?: string | null }) =>
  api<{ id: string; number: string }>('POST', '/support/tickets', b);
export const writeRequest = (id: string, body: string) => api('POST', `/support/tickets/${id}/messages`, { body });
export const rateRequest = (id: string, solved: boolean) => api('POST', `/support/tickets/${id}/rating`, { solved });

// ---- Changes from the team (live), for the open screens ----

const listeners = new Set<(id: string) => void>();
/** Called with the request's id when something new arrived for it. Returns the unsubscribe function. */
export function onSupportChange(fn: (id: string) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function supportChanged(id: string) {
  for (const fn of listeners) fn(id);
}
