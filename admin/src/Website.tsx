// Admin → Website: messages from the contact form on the website, and the launch waitlist (double opt-in: an address
// counts once its owner tapped the link in the confirmation email). New messages are also emailed to the team.
import { useCallback, useEffect, useState } from 'react';
import { api, when } from './api';
import type { Ctx } from './shared';

type Row = {
  id: string; kind: 'contact' | 'waitlist'; status: 'new' | 'done' | 'unconfirmed' | 'confirmed';
  topic: string | null; name: string | null; email: string; message: string | null; lang: string; created_at: number; confirmed_at: number | null;
};
type Data = { rows: Row[]; counts: { new: number; done: number; confirmed: number; unconfirmed: number } };
type View = 'new' | 'all' | 'confirmed' | 'unconfirmed';

const TOPIC: Record<string, [string, string]> = {
  customers: ['Customer', 'var(--butter)'], companions: ['Companion', 'var(--lilac)'], safety: ['Safety', 'var(--red-soft)'],
  press: ['Press', 'var(--blush)'], partners: ['Partnerships', 'var(--mint-soft)'],
};

export function Website({ say, refresh }: Ctx) {
  const [view, setView] = useState<View>('new');
  const [data, setData] = useState<Data | null>(null);
  const contact = view === 'new' || view === 'all';
  const load = useCallback(() => {
    api<Data>('GET', `/admin/site?kind=${contact ? 'contact' : 'waitlist'}&show=${view}`).then(setData).catch((e) => say(e.message));
  }, [contact, view, say]);
  useEffect(() => { setData(null); load(); }, [load]);

  const done = async (r: Row) => {
    try { await api('POST', `/admin/site/${r.id}/done`); load(); refresh(); } catch (e) { say((e as Error).message); }
  };
  const remove = async (r: Row) => {
    if (!confirm(r.kind === 'waitlist' ? `Remove ${r.email} from the waitlist for good?` : `Delete this message from ${r.email} for good?`)) return;
    try { await api('DELETE', `/admin/site/${r.id}`); say('Deleted.'); load(); refresh(); } catch (e) { say((e as Error).message); }
  };
  const copy = async () => {
    const list = (data?.rows ?? []).map((r) => r.email).join(', ');
    try { await navigator.clipboard.writeText(list); say(`${data?.rows.length ?? 0} addresses copied.`); } catch { say('Couldn’t copy here. Select the addresses in the table instead.'); }
  };
  const c = data?.counts;
  const tab = (v: View, label: string, n?: number) => (
    <button className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}{n ? ` (${n})` : ''}</button>
  );

  return (
    <>
      <h1>Website</h1>
      <p className="muted" style={{ maxWidth: 680 }}>
        Messages from the contact form, and the launch waitlist. Each new message also arrives under Tickets, where you can answer it and keep track,
        and is emailed to the team addresses. Marking a message done here resolves its ticket too.
        Messages are deleted after 12 months, sign-ups nobody confirmed after 30 days.
      </p>
      <div className="tabs" style={{ flexWrap: 'wrap', marginTop: 12 }}>
        {tab('new', 'New messages', c?.new)}
        {tab('all', 'All messages')}
        {tab('confirmed', 'Waitlist', c?.confirmed)}
        {tab('unconfirmed', 'Not confirmed yet', c?.unconfirmed)}
      </div>
      {!data ? <p className="muted">Loading…</p> : !data.rows.length ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>
          {view === 'new' ? 'No new messages.' : view === 'all' ? 'No messages yet.' : view === 'confirmed' ? 'Nobody on the waitlist yet.' : 'No sign-ups waiting for confirmation.'}
        </p></div>
      ) : contact ? (
        <div style={{ display: 'grid', gap: 14 }}>
          {data.rows.map((r) => {
            const [label, bg] = TOPIC[r.topic ?? 'customers'] ?? TOPIC.customers;
            return (
              <div key={r.id} className="card" style={{ display: 'grid', gap: 8, opacity: r.status === 'done' ? 0.65 : 1 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="pill" style={{ background: bg, margin: 0 }}>{label}</span>
                    {r.status === 'done' ? <span className="small muted">done</span> : null}
                  </div>
                  <span className="small muted">{when(r.created_at)}</span>
                </div>
                <div style={{ overflowWrap: 'anywhere' }}><b>{r.name}</b> <span className="small muted">({r.email}, {r.lang.toUpperCase()})</span></div>
                <blockquote style={{ margin: 0, padding: '10px 12px', background: 'var(--cream)', borderRadius: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.message}</blockquote>
                <div className="row" style={{ gap: 8 }}>
                  <a className="btn dark" style={{ textDecoration: 'none' }} href={`mailto:${r.email}?subject=${encodeURIComponent(r.lang === 'de' ? 'Deine Nachricht an ZeitMit' : 'Your message to ZeitMit')}`}>Reply by email</a>
                  {r.status === 'new' ? <button className="btn green" onClick={() => void done(r)}>Mark done</button> : null}
                  <button className="btn" onClick={() => void remove(r)}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          {view === 'confirmed' ? (
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <span className="small muted">Everyone here confirmed they want one email when ZeitMit launches.</span>
              <button className="btn dark" onClick={() => void copy()}>Copy all addresses</button>
            </div>
          ) : <p className="small muted" style={{ marginTop: 0 }}>They got a confirmation email but haven’t tapped the link. They don’t count until they do.</p>}
          <div className="scroll-x">
            <table>
              <thead><tr><th>Email</th><th>Language</th><th>Signed up</th>{view === 'confirmed' ? <th>Confirmed</th> : null}<th /></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ overflowWrap: 'anywhere' }}>{r.email}</td>
                    <td>{r.lang.toUpperCase()}</td>
                    <td>{when(r.created_at)}</td>
                    {view === 'confirmed' ? <td>{r.confirmed_at ? when(r.confirmed_at) : ''}</td> : null}
                    <td><button className="btn" onClick={() => void remove(r)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
