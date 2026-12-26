// Admin → Tickets: the support desk. One queue for everything that needs the team (reports, SOS and missed check-ins,
// safety feedback, flagged chats, payments that wait, website messages, requests from the app), most urgent first,
// and one ticket with everything around it: its history, the people, the booking and its evidence, replies to the
// person who raised it, internal notes, and the actions (refund, release, warning, suspension), each written into
// the history. The rules live in backend/src/lib/tickets.ts.
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, when } from './api';
import { MeetUp } from './MeetUp';
import { PersonLink } from './Person';
import { clock, type Ctx } from './shared';

type Category = 'safety' | 'report' | 'feedback' | 'payment' | 'account' | 'website' | 'other';
type Priority = 'urgent' | 'high' | 'normal' | 'low';
type Status = 'new' | 'open' | 'waiting' | 'resolved';
type View = 'action' | 'urgent' | 'waiting' | 'resolved' | 'all';
type Action = 'refund' | 'release' | 'warn' | 'suspend';

type Item = {
  id: string; number: string; category: Category; priority: Priority; status: Status; subject: string; source: string;
  dueAt: number | null; createdAt: number; updatedAt: number; resolvedAt: number | null;
  requester: { name: string; role: string }; about: string | null; booking: { act: string; when: string } | null; rating: number | null;
};
type Counts = { action: number; urgent: number; waiting: number; dueToday: number; overdue: number; resolvedWeek: number };
type Queue = { tickets: Item[]; counts: Counts };

type Person = {
  id: string; name: string; email: string; companion: boolean; admin: boolean; suspended: boolean; idChecked: boolean;
  bookings: number; reports60: number; respect: number | null; unsafe: number; lang: 'en' | 'de';
};
type Visitor = { name: string; email: string; website: true; lang: 'en' | 'de' };
type Ev = { id: string; kind: 'message' | 'reply' | 'auto' | 'note' | 'system' | 'action'; body: string; public: boolean; at: number; author: string | null; team: boolean };
type Saved = { id: string; title: string; action?: Action; en: string; de: string };
type Context =
  | { kind: 'checkin'; status: string; contactName: string; contactPhone: string; lat: number | null; lng: number | null; locAt: number | null; sosAt: number | null; live: string | null }
  | { kind: 'feedback'; safe: 'yes' | 'unsure' | 'no'; stars: number; tags: string[]; note: string }
  | { kind: 'report'; reason: string }
  | { kind: 'chat'; messages: { from: string; body: string; at: number }[] };
type Booking = {
  id: string; act: string; video: boolean; when: string; startsAt: number; place: string; total: string; fee: string; subtotal: string;
  status: string; payStatus: 'held' | 'released' | 'refunded';
  customer: { id: string; name: string }; companion: { id: string; name: string };
  arrived: { customer: string | null; companion: string | null };
};
type Detail = {
  id: string; number: string; category: Category; priority: Priority; status: Status; subject: string; source: string;
  dueAt: number | null; createdAt: number; resolvedAt: number | null; rating: number | null; canReply: boolean;
  requester: Person | Visitor | null; about: Person | null; context: Context | null; booking: Booking | null;
  related: { id: string; number: string; subject: string; status: Status }[];
  events: Ev[]; replies: Saved[];
};

const CATEGORY: Record<Category, string> = { safety: 'Safety', report: 'Report', feedback: 'Safety feedback', payment: 'Payment', account: 'Account', website: 'Website', other: 'Other' };
const TYPES: [Category | '', string][] = [['', 'All'], ['safety', 'Safety'], ['report', 'Reports'], ['feedback', 'Feedback'], ['payment', 'Payments'], ['account', 'Account'], ['website', 'Website'], ['other', 'Other']];
const SOURCE: Record<string, string> = {
  report: 'reported in the app', 'not-same-person': '“Not the same person”', feedback: '“How did it go?”', checkin: 'safety check-in',
  'flagged-chat': 'flagged chat message', 'payment-held': 'created by the system', 'video-settle': 'created by the system',
  website: 'contact form', app: 'Help & support in the app', team: 'opened by the team',
};
const PRIORITY: Record<Priority, [string, CSSProperties]> = {
  urgent: ['Urgent', { background: '#b3263f', color: '#fff' }],
  high: ['High', { background: 'var(--blush)' }],
  normal: ['Normal', { background: 'var(--butter)' }],
  low: ['Low', { background: '#eeeeee' }],
};
const STATUS: Record<Status, [string, string]> = {
  new: ['New', 'var(--lilac)'], open: ['Open', 'var(--mint-soft)'], waiting: ['Waiting on customer', 'var(--amber-soft)'], resolved: ['Resolved', '#eeeeee'],
};
const PAY: Record<Booking['payStatus'], string> = { held: 'Payment held', released: 'Paid out', refunded: 'Refunded' };

const nowS = () => Math.floor(Date.now() / 1000);
/** "8 min", "3 h 10 min", "18 h", "2 days". */
const span = (s: number) => {
  const m = Math.max(1, Math.round(Math.abs(s) / 60));
  if (m < 60) return `${m} min`;
  if (m < 10 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};
const sameDay = (a: number, b: number) => new Date(a * 1000).toLocaleDateString('en-GB', { timeZone: 'Europe/Berlin' }) === new Date(b * 1000).toLocaleDateString('en-GB', { timeZone: 'Europe/Berlin' });
/** "11:02" today, "19 Dec, 11:02" before. */
const stamp = (u: number) => (sameDay(u, nowS()) ? clock(u) : when(u));
/** The first name to greet someone with; none when all we have is an email address. */
const firstName = (name: string | undefined) => (!name || name.includes('@') ? '' : name.trim().split(/\s+/)[0]);
const isVisitor = (p: Person | Visitor | null): p is Visitor => !!p && 'website' in p;

const chip = (label: string, style: CSSProperties, title?: string) => (
  <span title={title} style={{ display: 'inline-block', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', ...style }}>{label}</span>
);
const prioChip = (p: Priority) => chip(PRIORITY[p][0], PRIORITY[p][1]);
const statusChip = (s: Status) => chip(STATUS[s][0], { background: STATUS[s][1], fontWeight: 600 });

/** Time left to answer: red within the hour or overdue, amber within 6 hours. */
function Due({ at, now }: { at: number | null; now: number }) {
  if (!at) return <span className="muted">—</span>;
  const s = at - now;
  if (s <= 0) return <b style={{ color: '#b3263f', whiteSpace: 'nowrap' }}>Overdue {span(s)}</b>;
  return <span style={{ fontWeight: 700, whiteSpace: 'nowrap', color: s <= 3600 ? '#b3263f' : s <= 6 * 3600 ? '#8a5300' : undefined }}>{span(s)}</span>;
}

/** The Tickets page: the queue, or one ticket. `open` lives in App, so the ticket stays open around a call log. */
export function Tickets({ say, refresh, open, setOpen, openCall, openPerson }: Ctx & { open: string | null; setOpen: (id: string | null) => void; openCall: (id: string) => void; openPerson: (id: string) => void }) {
  return open
    ? <Ticket key={open} id={open} say={say} refresh={refresh} back={() => { setOpen(null); refresh(); }} go={setOpen} openCall={openCall} openPerson={openPerson} />
    : <TicketQueue say={say} open={setOpen} />;
}

// ---------------------------------------------------------------- The queue

function TicketQueue({ say, open }: { say: Ctx['say']; open: (id: string) => void }) {
  const [view, setView] = useState<View>('action');
  const [type, setType] = useState<Category | ''>('');
  const [q, setQ] = useState('');
  const [d, setD] = useState<Queue | null>(null);
  const [now, setNow] = useState(nowS());
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => {
    // A search looks through every ticket, whatever view is picked.
    const p = new URLSearchParams({ view: q.trim() ? 'all' : view });
    if (type) p.set('category', type);
    if (q.trim()) p.set('q', q.trim());
    api<Queue>('GET', `/admin/tickets?${p}`).then((r) => { setD(r); setNow(nowS()); }).catch((e) => say((e as Error).message));
  }, [view, type, q, say]);
  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    const every = setInterval(load, 30000); // new tickets and running clocks without reloading the page
    return () => { clearTimeout(t); clearInterval(every); };
  }, [load, q]);

  const c = d?.counts;
  const stat = (n: number | undefined, label: string, v: View, hot = false, extra?: ReactNode) => (
    <button className="card stat" onClick={() => setView(v)} style={{ textAlign: 'left', cursor: 'pointer', background: hot ? 'var(--red-soft)' : undefined }}>
      <div className="n" style={{ color: hot ? '#b3263f' : undefined }}>{n ?? '–'}</div>
      <div className="l">{label}{extra}</div>
    </button>
  );
  const pill = (v: View, label: string, n?: number) => (
    <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}{n ? ` · ${n}` : ''}</button>
  );
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16 }}>
        <div>
          <h1 style={{ marginBottom: 6 }}>Tickets</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 640 }}>Most urgent first. Every ticket has a reply time, and the person who raised it gets each update in the app.</p>
        </div>
        <button className="btn dark" onClick={() => setCreating((x) => !x)}>{creating ? 'Close' : 'New ticket'}</button>
      </div>
      {creating ? <NewTicket say={say} done={(id) => { setCreating(false); open(id); }} /> : null}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 18 }}>
        {stat(c?.urgent, 'Urgent: answer now', 'urgent', !!c?.urgent)}
        {stat(c?.dueToday, 'Reply due today', 'action', false, c?.overdue ? <b style={{ color: '#b3263f' }}> · {c.overdue} overdue</b> : null)}
        {stat(c?.waiting, 'Waiting on the customer', 'waiting')}
        {stat(c?.resolvedWeek, 'Resolved this week', 'resolved')}
      </div>
      <div className="tabs" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        {pill('action', 'Needs action', c?.action)}
        {pill('urgent', 'Urgent', c?.urgent)}
        {pill('waiting', 'Waiting on customer', c?.waiting)}
        {pill('resolved', 'Resolved')}
        {pill('all', 'All')}
      </div>
      <div className="row" style={{ marginBottom: 14, gap: 8 }}>
        <span className="small" style={{ fontWeight: 700, color: 'var(--gray)' }}>Type</span>
        {TYPES.map(([k, l]) => (
          <button key={l} onClick={() => setType(k)} style={{
            border: '1.5px solid var(--ink)', borderRadius: 999, padding: '5px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            background: type === k ? 'var(--ink)' : 'var(--white)', color: type === k ? 'var(--white)' : 'var(--ink)',
          }}>{l}</button>
        ))}
        <input className="search" style={{ margin: 0, flex: '1 1 220px', minWidth: 0 }} placeholder="Search all: ZT-1047, name, email" aria-label="Search tickets" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="card" style={{ overflowX: 'auto', padding: '14px 8px 6px' }}>
        {!d ? <p className="muted" style={{ padding: '0 10px' }}>Loading…</p> : !d.tickets.length ? (
          <p className="muted" style={{ padding: '0 10px' }}>
            {q ? 'No tickets match.' : view === 'action' ? 'Nothing needs you right now.' : view === 'urgent' ? 'Nothing urgent.' : view === 'waiting' ? 'Nobody to wait for.' : 'No tickets here yet.'}
          </p>
        ) : (
          <table style={{ minWidth: 820 }}>
            <thead><tr><th>Priority</th><th>Ticket</th><th>From</th><th>Booking</th><th>Reply due</th><th>Status</th></tr></thead>
            <tbody>{d.tickets.map((t) => (
              <tr key={t.id} onClick={() => open(t.id)} style={{ cursor: 'pointer', background: t.priority === 'urgent' && t.status !== 'resolved' ? 'var(--cream)' : undefined }}>
                <td>{prioChip(t.priority)}</td>
                <td>
                  <button className="link" style={{ fontSize: 14, textDecoration: 'none' }} onClick={(e) => { e.stopPropagation(); open(t.id); }}>{t.number} · {t.subject}</button>
                  <div className="small muted">{CATEGORY[t.category]} · {SOURCE[t.source] ?? t.source}{t.about ? ` · about ${t.about}` : ''}</div>
                </td>
                <td><b>{t.requester.name}</b><div className="small muted">{t.requester.role === 'Website' ? 'Not signed up' : t.requester.role}</div></td>
                <td>{t.booking ? <>{t.booking.act}<div className="small muted">{t.booking.when}</div></> : <span className="muted">—</span>}</td>
                <td>{t.status === 'resolved' ? <span className="small muted">{t.resolvedAt ? stamp(t.resolvedAt) : '—'}</span> : <Due at={t.dueAt} now={now} />}</td>
                <td>{statusChip(t.status)}{t.rating === 0 ? <div className="small" style={{ color: '#b3263f', fontWeight: 700, marginTop: 4 }}>Not solved</div> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>Reply times: Urgent 1 hour · High 4 hours · Normal 24 hours · Low 2 days. The clock pauses while a ticket waits on the customer.</p>
    </>
  );
}

/** A ticket the team opens itself: a phone call, an email. With a member's email, they see it in the app. */
function NewTicket({ say, done }: { say: Ctx['say']; done: (id: string) => void }) {
  const [f, setF] = useState({ subject: '', category: 'other' as Category, priority: 'normal' as Priority, email: '', bookingId: '', note: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const field: CSSProperties = { border: '2px solid var(--ink)', borderRadius: 12, padding: '8px 10px', background: 'var(--white)', width: '100%', font: 'inherit' };
  return (
    <form className="card" style={{ display: 'grid', gap: 10, marginBottom: 18 }} onSubmit={(e) => {
      e.preventDefault();
      setBusy(true);
      api<{ id: string; number: string }>('POST', '/admin/tickets', f)
        .then((r) => { say(`${r.number} opened.`); done(r.id); })
        .catch((x) => say((x as Error).message)).finally(() => setBusy(false));
    }}>
      <h2 style={{ fontSize: 20 }}>New ticket</h2>
      <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700 }}>Subject<input style={field} value={f.subject} onChange={set('subject')} placeholder="Called about a refund" required /></label>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, flex: '1 1 160px' }}>Type
          <select style={field} value={f.category} onChange={set('category')}>{(Object.keys(CATEGORY) as Category[]).map((k) => <option key={k} value={k}>{CATEGORY[k]}</option>)}</select>
        </label>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, flex: '1 1 160px' }}>Priority
          <select style={field} value={f.priority} onChange={set('priority')}>{(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k][0]}</option>)}</select>
        </label>
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, flex: '1 1 220px' }}>Their email (optional)<input style={field} type="email" value={f.email} onChange={set('email')} placeholder="Members see the ticket in the app" /></label>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, flex: '1 1 220px' }}>Booking reference (optional)<input style={field} value={f.bookingId} onChange={set('bookingId')} placeholder="bk_…" /></label>
      </div>
      <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700 }}>Internal note (optional)<textarea className="note" value={f.note} onChange={set('note')} placeholder="What it’s about. Only the team sees this." /></label>
      <div><button className="btn dark" disabled={busy}>{busy ? 'Opening…' : 'Open ticket'}</button></div>
    </form>
  );
}

// ---------------------------------------------------------------- One ticket

function Ticket({ id, say, refresh, back, go, openCall, openPerson }: Ctx & { id: string; back: () => void; go: (id: string) => void; openCall: (id: string) => void; openPerson: (id: string) => void }) {
  const [t, setT] = useState<Detail | null>(null);
  const [now, setNow] = useState(nowS());
  const [evidence, setEvidence] = useState(false);
  const [tab, setTab] = useState<'reply' | 'note'>('reply');
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [runAction, setRunAction] = useState(true);
  const [byEmail, setByEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<Detail>('GET', `/admin/tickets/${id}`).then((r) => { setT(r); setNow(nowS()); }).catch((e) => say((e as Error).message));
  }, [id, say]);
  useEffect(() => { load(); const every = setInterval(load, 30000); return () => clearInterval(every); }, [load]);
  useEffect(() => { if (t && !t.canReply) setTab('note'); }, [t]);
  if (!t) return <><div className="crumb"><button onClick={back}>← All tickets</button></div><p className="muted">Loading…</p></>;

  const req = t.requester;
  const visitor = isVisitor(req);
  const first = firstName(req?.name) || req?.name || 'them';
  const b = t.booking;
  const about = t.about;
  const can: Record<Action, boolean> = {
    refund: !!b && b.payStatus !== 'refunded',
    release: !!b && !b.video && b.status === 'confirmed' && b.payStatus === 'held' && b.startsAt <= now,
    warn: !!about && !about.admin,
    suspend: !!about && !about.admin && !about.suspended,
  };
  const reply = t.replies.find((r) => r.id === saved);
  const actionLabel = (a: Action) => (a === 'refund' ? `refund ${b?.total} to ${b?.customer.name}` : a === 'release' ? `release ${b?.subtotal} to ${b?.companion.name}`
    : a === 'warn' ? `send ${about?.name} a warning` : `suspend ${about?.name}’s account`);
  const roleOf = (p: Person) => (p.admin ? 'Team' : b?.customer.id === p.id ? 'Customer' : b?.companion.id === p.id ? 'Companion' : p.companion ? 'Companion' : 'Customer');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); load(); refresh(); } catch (e) { say((e as Error).message); load(); } finally { setBusy(false); }
  };
  /** Runs an action after one confirmation. False when cancelled. */
  const act = async (a: Action) => {
    const ask = a === 'refund'
      ? b!.payStatus === 'held'
        ? `Refund ${b!.total} to ${b!.customer.name} in full and cancel the booking?`
        : `Refund ${b!.total} to ${b!.customer.name} in full? It was paid out already: ${b!.companion.name}’s earnings go down by ${b!.subtotal}.`
      : a === 'release' ? `Release ${b!.subtotal} to ${b!.companion.name} without the meet code? ${b!.customer.name} is charged ${b!.total}.`
        : a === 'warn' ? `Send ${about!.name} a warning? They get a notification: “We received a report about you. Please keep to our community guidelines…”`
          : `Suspend ${about!.name}’s account? They’re logged out and can’t use ZeitMit until you reactivate them under Users.`;
    if (!confirm(ask)) return false;
    const r = await api<{ done: string }>('POST', `/admin/tickets/${t.id}/action`, { action: a });
    say(r.done);
    return true;
  };
  const choose = (sid: string) => {
    setSaved(sid);
    const r = t.replies.find((x) => x.id === sid);
    if (!r) return;
    const lang = req?.lang === 'de' ? 'de' : 'en';
    const name = firstName(req?.name);
    setText((name ? r[lang] : r[lang].replace(/^(Hi|Hallo) \{name\}, /, '$1, ')).replace(/\{name\}/g, name));
    setRunAction(true);
  };
  const send = (resolve: boolean) => void run(async () => {
    if (tab === 'note') {
      await api('POST', `/admin/tickets/${t.id}/note`, { body: text });
      say('Note added.');
    } else {
      if (reply?.action && runAction && can[reply.action] && !(await act(reply.action))) return;
      await api('POST', `/admin/tickets/${t.id}/reply`, { body: text, email: byEmail, resolve });
      say(resolve ? `Sent to ${first} and resolved.` : `Sent to ${first}.`);
    }
    setText(''); setSaved(''); setByEmail(false);
  });
  const patch = (body: { priority?: Priority; status?: Status }) => {
    // Members who never heard from the team get an automatic closing message (website visitors don't).
    if (body.status === 'resolved' && req && !visitor && !t.events.some((e) => e.kind === 'reply')
      && !confirm(`Resolve without replying? ${first} gets an automatic message that it’s been looked into and closed.`)) return;
    void run(async () => { await api('PATCH', `/admin/tickets/${t.id}`, body); });
  };

  const due = t.status === 'resolved' ? chip(`Resolved ${t.resolvedAt ? stamp(t.resolvedAt) : ''}`, { background: '#eeeeee', border: '2px solid var(--ink)', padding: '7px 14px', fontSize: 14 })
    : t.status === 'waiting' ? chip(`Waiting on ${first}: the clock is paused`, { background: 'var(--amber-soft)', border: '2px solid var(--ink)', padding: '7px 14px', fontSize: 14, color: '#8a5300' })
      : t.dueAt && t.dueAt <= now ? chip(`Reply overdue by ${span(t.dueAt - now)}`, { background: '#b3263f', color: '#fff', border: '2px solid var(--ink)', padding: '7px 14px', fontSize: 14 })
        : t.dueAt ? chip(`Reply due in ${span(t.dueAt - now)}`, { background: t.dueAt - now <= 3600 ? 'var(--red-soft)' : 'var(--amber-soft)', border: '2px solid var(--ink)', padding: '7px 14px', fontSize: 14, color: t.dueAt - now <= 3600 ? '#b3263f' : '#8a5300' })
          : null;
  const select: CSSProperties = { border: '2px solid var(--ink)', borderRadius: 12, padding: '7px 10px', fontWeight: 700, font: 'inherit' };
  const check: CSSProperties = { display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' };

  return (
    <>
      <div className="crumb"><button onClick={back}>← All tickets</button></div>
      <div className="small" style={{ fontWeight: 700, color: 'var(--gray)', marginTop: 8 }}>
        {t.number} · {CATEGORY[t.category]} · created {stamp(t.createdAt)}{SOURCE[t.source] ? `, ${SOURCE[t.source]}` : ''}
      </div>
      <h1 style={{ fontSize: 32, margin: '4px 0 14px' }}>{t.subject}</h1>
      <div className="row" style={{ alignItems: 'flex-end', gap: 12, marginBottom: 18 }}>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, color: 'var(--gray)' }}>Priority
          <select aria-label="Priority" disabled={busy} value={t.priority} onChange={(e) => patch({ priority: e.target.value as Priority })} style={{ ...select, ...PRIORITY[t.priority][1] }}>
            {(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p][0]}</option>)}
          </select>
        </label>
        <label className="small" style={{ display: 'grid', gap: 4, fontWeight: 700, color: 'var(--gray)' }}>Status
          <select aria-label="Status" disabled={busy} value={t.status} onChange={(e) => patch({ status: e.target.value as Status })} style={{ ...select, background: STATUS[t.status][1] }}>
            {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}
          </select>
        </label>
        {due}
        {t.rating === 1 ? chip(`${first} says this solved it`, { background: 'var(--mint-soft)', padding: '7px 14px', fontSize: 14 }) : null}
        {t.rating === 0 ? chip(`${first} says it isn’t solved`, { background: 'var(--red-soft)', color: '#b3263f', padding: '7px 14px', fontSize: 14 }) : null}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
        <div style={{ flex: '2 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {t.context ? <ContextCard c={t.context} now={now} /> : null}
          {evidence && b && !b.video ? (
            <div style={{ display: 'grid', gap: 6 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>Meet-up evidence</b><button className="link" onClick={() => setEvidence(false)}>Hide</button></div>
              <MeetUp id={b.id} say={say} onChanged={load} hideActions />
            </div>
          ) : null}
          {t.events.map((e) => <Event key={e.id} e={e} t={t} first={first} roleOf={roleOf} />)}

          <div className="card" style={{ display: 'grid', gap: 10 }}>
            <div className="row" style={{ gap: 8 }}>
              {t.canReply ? (
                <button onClick={() => setTab('reply')} style={tabStyle(tab === 'reply')}>{visitor ? `Reply to ${first} by email` : `Reply to ${first}`}</button>
              ) : null}
              <button onClick={() => setTab('note')} style={tabStyle(tab === 'note')}>Internal note</button>
              {!t.canReply ? <span className="small muted">Opened by the system: there’s nobody to reply to.</span> : null}
            </div>
            {tab === 'reply' ? (
              <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, color: 'var(--gray)', flexWrap: 'wrap' }}>Saved reply
                <select value={saved} onChange={(e) => choose(e.target.value)} style={{ border: '2px solid var(--ink)', borderRadius: 12, padding: '7px 10px', background: 'var(--white)', font: 'inherit', fontWeight: 400, color: 'var(--ink)', maxWidth: '100%' }}>
                  <option value="">Choose one, or write your own</option>
                  {t.replies.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                </select>
              </label>
            ) : null}
            <textarea aria-label={tab === 'reply' ? 'Reply' : 'Internal note'} className="note" value={text} onChange={(e) => setText(e.target.value)} rows={5}
              style={{ borderStyle: tab === 'note' ? 'dashed' : 'solid', background: tab === 'note' ? 'var(--butter)' : 'var(--white)', lineHeight: 1.5 }}
              placeholder={tab === 'reply' ? `Write to ${first}. They get it in the app${visitor ? ' (by email: they aren’t signed up)' : ''}.` : 'Only the team sees this.'} />
            {tab === 'reply' && reply?.action ? (
              can[reply.action] ? (
                <label className="small" style={check}><input type="checkbox" checked={runAction} onChange={(e) => setRunAction(e.target.checked)} /><span>Also run the saved reply’s action: {actionLabel(reply.action)}</span></label>
              ) : <span className="small muted">This saved reply’s action ({reply.action}) isn’t possible on this ticket, so only the text is sent.</span>
            ) : null}
            {tab === 'reply' && req && !visitor ? (
              <label className="small" style={check}><input type="checkbox" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} /><span style={{ overflowWrap: 'anywhere' }}>Also send by email to {req.email}</span></label>
            ) : null}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              {tab === 'note' ? (
                <button className="btn dark" disabled={busy || text.trim().length < 2} onClick={() => send(false)}>Add note</button>
              ) : (
                <>
                  <button className="btn" disabled={busy || text.trim().length < 2} onClick={() => send(false)}>Send reply</button>
                  <button className="btn dark" disabled={busy || text.trim().length < 2} onClick={() => send(true)}>Send and resolve</button>
                </>
              )}
            </div>
          </div>
        </div>

        <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card" style={{ display: 'grid', gap: 12 }}>
            <h2 style={{ fontSize: 18 }}>People</h2>
            {req ? <PersonBlock p={req} label="raised it" role={visitor ? 'Website · not signed up' : roleOf(req)} open={openPerson} /> : <div className="small muted">Opened automatically by ZeitMit.</div>}
            {about ? <div style={{ borderTop: '1px solid var(--hair)', paddingTop: 12 }}><PersonBlock p={about} label={t.category === 'report' ? 'reported' : 'about'} role={roleOf(about)} open={openPerson} /></div> : null}
          </div>

          {b ? (
            <div className="card" style={{ display: 'grid', gap: 6, fontSize: 14 }}>
              <h2 style={{ fontSize: 18 }}>Booking</h2>
              <b>{b.act} · {b.when}</b>
              {b.place ? <div>{b.place}</div> : null}
              <div>{b.total}: {b.subtotal} for {b.companion.name} + {b.fee} fee</div>
              <div>{PAY[b.payStatus]} · booking {b.status}</div>
              {b.arrived.customer || b.arrived.companion ? (
                <div>“I’m here”: {[b.arrived.customer ? `${b.customer.name} ${b.arrived.customer}` : null, b.arrived.companion ? `${b.companion.name} ${b.arrived.companion}` : null].filter(Boolean).join(', ')}</div>
              ) : null}
              {b.video
                ? <button className="link" style={{ justifySelf: 'start' }} onClick={() => openCall(b.id)}>Open the call log</button>
                : <button className="link" style={{ justifySelf: 'start' }} onClick={() => { setEvidence(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open the meet-up evidence</button>}
              <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{b.id}</div>
            </div>
          ) : null}

          {can.refund || can.release || about ? (
            <div className="card" style={{ display: 'grid', gap: 8 }}>
              <h2 style={{ fontSize: 18 }}>Actions</h2>
              {can.refund ? <button className="btn green" style={{ textAlign: 'left' }} disabled={busy} onClick={() => void run(async () => { await act('refund'); })}>Refund {b!.customer.name} in full ({b!.total})</button> : null}
              {can.release ? <button className="btn" style={{ textAlign: 'left' }} disabled={busy} onClick={() => void run(async () => { await act('release'); })}>Release {b!.subtotal} to {b!.companion.name}</button> : null}
              {can.warn ? <button className="btn" style={{ textAlign: 'left' }} disabled={busy} onClick={() => void run(async () => { await act('warn'); })}>Send {about!.name} a warning</button> : null}
              {can.suspend ? <button className="btn red" style={{ textAlign: 'left' }} disabled={busy} onClick={() => void run(async () => { await act('suspend'); })}>Suspend {about!.name}’s account</button> : null}
              {about?.suspended ? <div className="small" style={{ fontWeight: 700, color: '#b3263f' }}>{about.name}’s account is suspended. Reactivate it under Users.</div> : null}
              <div className="small muted">Every action asks once to confirm and is written into the ticket’s history.</div>
            </div>
          ) : null}

          {t.related.length ? (
            <div className="card" style={{ display: 'grid', gap: 6 }}>
              <h2 style={{ fontSize: 18 }}>{about ? `Other tickets about ${about.name}` : 'Other tickets for this booking'}</h2>
              {t.related.map((r) => (
                <button key={r.id} className="link" style={{ fontWeight: 600, textDecoration: 'none' }} onClick={() => { go(r.id); window.scrollTo(0, 0); }}>
                  <span style={{ textDecoration: 'underline' }}>{r.number}</span> · {r.subject} · {STATUS[r.status][0]}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

const tabStyle = (on: boolean): CSSProperties => ({
  border: '2px solid var(--ink)', borderRadius: 999, padding: '6px 14px', fontWeight: on ? 700 : 600, cursor: 'pointer',
  background: on ? 'var(--ink)' : 'var(--white)', color: on ? 'var(--white)' : 'var(--ink)',
});

function PersonBlock({ p, label, role, open }: { p: Person | Visitor; label: string; role: string; open: (id: string) => void }) {
  if (isVisitor(p)) {
    return <div style={{ display: 'grid', gap: 2 }}><b>{p.name} <span style={{ fontWeight: 400, color: 'var(--gray)' }}>· {label}</span></b><span className="small muted">{role} · {p.email}</span></div>;
  }
  const facts = [role, p.idChecked ? 'ID checked' : 'ID not checked', `${p.bookings} booking${p.bookings === 1 ? '' : 's'}`, p.lang === 'de' ? 'uses the app in German' : null].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      <b><PersonLink id={p.id} name={p.name} open={open} /> <span style={{ fontWeight: 400, color: 'var(--gray)' }}>· {label}</span></b>
      <span className="small muted" style={{ overflowWrap: 'anywhere' }}>{p.email}</span>
      <span className="small">{facts}</span>
      <span className="small" style={{ fontWeight: p.reports60 ? 700 : 400, color: p.reports60 > 1 ? '#b3263f' : undefined }}>
        {p.reports60 ? `${p.reports60} report${p.reports60 === 1 ? '' : 's'} about them in 60 days` : 'No reports about them in 60 days'}
      </span>
      {p.respect !== null || p.unsafe ? (
        <span className="small">{p.respect !== null ? `Respect ${p.respect}★ on average` : ''}{p.respect !== null && p.unsafe ? ' · ' : ''}{p.unsafe ? <b style={{ color: '#b3263f' }}>{p.unsafe}× didn’t feel safe with them</b> : null}</span>
      ) : null}
      {p.suspended ? <span className="small" style={{ fontWeight: 700, color: '#b3263f' }}>Suspended</span> : null}
    </div>
  );
}

/** What the ticket came from: the SOS with the trusted contact and location, the feedback answer, the flagged messages. */
function ContextCard({ c, now }: { c: Context; now: number }) {
  if (c.kind === 'checkin') {
    const sos = c.status === 'sos';
    return (
      <div className="card" style={{ background: sos ? 'var(--red-soft)' : 'var(--amber-soft)', display: 'grid', gap: 6, fontSize: 14 }}>
        <b style={{ color: sos ? '#b3263f' : '#8a5300' }}>{sos ? `SOS pressed${c.sosAt ? ` at ${stamp(c.sosAt)}` : ''}` : c.status === 'alerted' ? 'Missed check-in: the trusted contact was alerted' : `Check-in ${c.status}`}</b>
        <div>Trusted contact: {c.contactName} · <a href={`tel:${c.contactPhone.replace(/[^\d+]/g, '')}`}>{c.contactPhone}</a></div>
        <div>
          {c.lat !== null && c.lng !== null
            ? <>Last location: <a target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lng}#map=17/${c.lat}/${c.lng}`}>open the map</a>{c.locAt ? ` · ${span(now - c.locAt)} ago` : ''}</>
            : 'No location shared.'}
          {c.live ? <> · <a target="_blank" rel="noreferrer" href={c.live}>live page</a></> : null}
        </div>
        <div className="small">In an emergency, call 112.</div>
      </div>
    );
  }
  if (c.kind === 'feedback') {
    const safe = c.safe === 'no' ? ['Didn’t feel safe', 'var(--red-soft)'] : c.safe === 'unsure' ? ['Not sure they were safe', 'var(--amber-soft)'] : ['Felt safe', 'var(--mint-soft)'];
    return (
      <div className="card" style={{ display: 'grid', gap: 8, fontSize: 14 }}>
        <b>“How did it go?”</b>
        <div className="row" style={{ gap: 8 }}>
          {chip(safe[0], { background: safe[1] })}
          <span title={`Respect: ${c.stars} of 5`} style={{ fontSize: 18, letterSpacing: 1, color: '#e0a100' }}>{'★'.repeat(c.stars)}<span style={{ color: '#d6d2c4' }}>{'★'.repeat(5 - c.stars)}</span></span>
          {c.tags.map((x) => <span key={x} className="pill" style={{ margin: 0 }}>{x}</span>)}
        </div>
      </div>
    );
  }
  if (c.kind === 'chat') {
    return (
      <div className="card" style={{ background: 'var(--cream)', display: 'grid', gap: 8, fontSize: 14 }}>
        <b>Flagged messages</b>
        <span className="small muted">Flagged automatically: contact details, paying outside ZeitMit or a sexual request.</span>
        {c.messages.map((m, i) => <div key={i}><span className="small muted">{m.from} · {stamp(m.at)}</span><div>“{m.body}”</div></div>)}
      </div>
    );
  }
  return <div className="small muted">Reason given: <b style={{ color: 'var(--ink)' }}>{c.reason}</b></div>;
}

function Event({ e, t, first, roleOf }: { e: Ev; t: Detail; first: string; roleOf: (p: Person) => string }) {
  const body = <p style={{ margin: '6px 0 0', lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{e.body}</p>;
  const head = (s: string) => <div className="small" style={{ fontWeight: 700, color: 'var(--gray)' }}>{s}</div>;
  const box = (bg: string, extra: CSSProperties = {}) => ({ background: bg, border: '2px solid var(--ink)', borderRadius: 18, padding: '14px 16px', ...extra });
  const req = t.requester;
  if (e.kind === 'system') return <div className="small muted" style={{ padding: '0 4px' }}>{stamp(e.at)} · {e.body}{e.author ? ` · ${e.author}` : ''}</div>;
  if (e.kind === 'action') return <div className="small" style={{ padding: '0 4px', fontWeight: 700 }}>✓ {e.body} <span className="muted" style={{ fontWeight: 400 }}>· {e.author ?? 'Team'} · {stamp(e.at)}</span></div>;
  if (e.kind === 'auto') return <div style={box('var(--white)')}>{head(`Automatic reply to ${first} · ${stamp(e.at)} · in the app`)}{body}</div>;
  if (e.kind === 'note') return <div style={box('var(--butter)', { borderStyle: 'dashed' })}>{head(`Internal note · ${e.author ?? 'Team'} · ${stamp(e.at)} · only the team sees this`)}{body}</div>;
  if (e.kind === 'reply') return <div style={box('var(--white)', { boxShadow: '3px 3px 0 var(--pink)' })}>{head(`${e.author ?? 'Team'} to ${first} · ${stamp(e.at)} · ${isVisitor(req) ? 'by email' : 'in the app'}`)}{body}</div>;
  const role = !req ? '' : isVisitor(req) ? ' · Website' : ` · ${roleOf(req)}`;
  return <div style={box('var(--lilac)')}>{head(`${e.author ?? req?.name ?? 'Requester'}${role} · ${stamp(e.at)}`)}{body}</div>;
}
