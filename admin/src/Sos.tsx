// Admin → SOS: every SOS from a meet-up. How many (last 24 hours, 7 and 30 days), which are still open, and for each:
// who, at which meet-up, where (map link), whether the trusted contact got the automatic email, when they said they're
// safe, and its ticket. Each SOS is also an urgent ticket under Tickets, where the team answers.
import { useCallback, useEffect, useState } from 'react';
import { api, when } from './api';
import type { Ctx } from './shared';

type Mail = 'sent' | 'failed' | 'none';
type Ev = {
  id: string; at: number; presses: number; open: boolean; safeAt: number | null;
  person: { id: string; name: string; email: string; role: 'Customer' | 'Companion' | null };
  meet: { id: string; act: string; when: string; hours: number | null; place: string; with: string } | null;
  map: string | null; locAt: number | null;
  contact: { name: string; phone: string; mail: Mail } | null;
  ticket: { id: string; number: string; status: string } | null;
};
type Data = { counts: { day: number; week: number; month: number; open: number }; events: Ev[] };

const MAIL: Record<Mail, string> = { sent: 'emailed automatically', failed: 'the automatic email didn’t go out', none: 'no email address saved' };

export function Sos({ say, refresh, openTicket, openPerson }: Ctx & { openTicket: (id: string) => void; openPerson: (id: string) => void }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => {
    api<Data>('GET', `/admin/sos?days=${days}`).then(setData).catch((e) => say(e.message));
  }, [days, say]);
  // An SOS can come in any moment: look again every 30 seconds while this page is open.
  useEffect(() => {
    load();
    const timer = setInterval(() => { load(); refresh(); }, 30_000);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const tiles: [string, number | undefined][] = [
    ['Open now', data?.counts.open], ['Last 24 hours', data?.counts.day], ['Last 7 days', data?.counts.week], ['Last 30 days', data?.counts.month],
  ];
  return (
    <>
      <h1>SOS</h1>
      <p className="muted" style={{ maxWidth: 720 }}>
        Every SOS from a meet-up, also as an urgent ticket. Call the person first, then their trusted contact. If you reach nobody and it looks
        serious, call 110 and give the location. An SOS is closed when the person presses “I’m safe now” or you resolve its ticket.
      </p>
      <div className="grid stats" style={{ margin: '12px 0 16px' }}>
        {tiles.map(([label, n]) => (
          <div key={label} className="card stat" style={label === 'Open now' && n ? { outline: '3px solid var(--rose, #B0124E)' } : undefined}>
            <div className="n">{n ?? '…'}</div>
            <div className="l">{label}</div>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginBottom: 12, gap: 8 }}>
        <label className="small" htmlFor="sos-days">Show</label>
        <select id="sos-days" value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ border: '2px solid var(--ink)', borderRadius: 12, padding: '6px 10px', background: 'var(--white)', font: 'inherit' }}>
          <option value={7}>the last 7 days</option>
          <option value={30}>the last 30 days</option>
          <option value={90}>the last 90 days</option>
          <option value={365}>the last year</option>
        </select>
        <span className="small muted">(open ones always show)</span>
      </div>
      {!data ? <p className="muted">Loading…</p> : !data.events.length ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>No SOS in this time. Good.</p></div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {data.events.map((e) => (
            <div key={e.id} className="card" style={{ display: 'grid', gap: 8, opacity: e.open ? 1 : 0.8, outline: e.open ? '3px solid var(--rose, #B0124E)' : undefined }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="pill" style={{ margin: 0, background: e.open ? 'var(--blush)' : 'var(--mint-soft)' }}>
                    {e.open ? 'Open' : e.safeAt ? `Safe at ${when(e.safeAt)}` : 'Closed'}
                  </span>
                  <span className="small muted">{e.presses > 1 ? `pressed ${e.presses}×` : 'pressed once'}</span>
                </div>
                <span className="small muted">{when(e.at)}</span>
              </div>
              <div style={{ overflowWrap: 'anywhere' }}>
                <button className="btn" style={{ padding: '2px 8px' }} onClick={() => openPerson(e.person.id)}>{e.person.name || e.person.email}</button>
                <span className="small muted"> {e.person.email}{e.person.role ? ` · ${e.person.role}` : ''}</span>
              </div>
              <div className="small">
                {e.meet ? <>{e.meet.act} with <b>{e.meet.with}</b> · {e.meet.when}{e.meet.hours ? ` · ${e.meet.hours} h` : ''} · {e.meet.place || 'no place in the booking'}</> : <span className="muted">No meet-up found right now.</span>}
              </div>
              <div className="small">
                {e.map ? (
                  <><a href={e.map} target="_blank" rel="noopener noreferrer">Open the location on a map</a>{e.locAt ? <span className="muted"> · from {when(e.locAt)}</span> : null}</>
                ) : <span className="muted">No location shared.</span>}
              </div>
              <div className="small">
                {e.contact ? (
                  <>Trusted contact: <b>{e.contact.name}</b>{e.contact.phone ? <> · <a href={`tel:${e.contact.phone.replace(/[^\d+]/g, '')}`}>{e.contact.phone}</a></> : null} · <span className={e.contact.mail === 'sent' ? '' : 'muted'}>{MAIL[e.contact.mail]}</span></>
                ) : <span className="muted">No trusted contact saved.</span>}
              </div>
              {e.ticket ? (
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn dark" onClick={() => openTicket(e.ticket!.id)}>Open ticket {e.ticket.number}</button>
                  <span className="small muted">{e.ticket.status}</span>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
