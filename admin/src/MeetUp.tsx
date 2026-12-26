// How an in-person meet-up started, to decide a report ("not the same person") or a payment whose code was never
// entered: both "I'm here" selfies next to the photos to compare them with (the customer's verified photo from the ID
// check, the companion's profile photo), with the time and how far apart they were. Selfies and locations are deleted
// after a week (30 days while something is open), so decide within that time.
import { useCallback, useEffect, useState } from 'react';
import { api, eur, photoSrc, when } from './api';

type Arrival = { at: number; photoUrl: string | null; skipped: string | null; cleared: boolean; lat: number | null; lng: number | null; accuracy: number | null } | null;
type Meet = {
  id: string; act: string; when: string; place: string; status: string; pay: string; total: number; subtotal: number; codeAttempts: number; started: boolean;
  customer: { name: string; email: string; verifiedPhotoUrl: string | null; arrival: Arrival };
  companion: { name: string; email: string; photoUrl: string | null; arrival: Arrival };
  apartMetres: number | null;
  reports: { id: string; reason: string; status: string; created_at: number; reporter: string }[];
  keepDays: number;
};

const clock = (u: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(u * 1000));

function Pic({ label, url, priv }: { label: string; url: string | null; priv: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div className="small" style={{ fontWeight: 700 }}>{label}</div>
      {url ? <a href={photoSrc(url, priv)} target="_blank" rel="noreferrer"><img className="ph" src={photoSrc(url, priv)} alt={label} /></a> : <div className="ph" style={{ display: 'grid', placeItems: 'center' }}><span className="small muted">None</span></div>}
    </div>
  );
}

function Side({ title, name, email, refLabel, refUrl, refPrivate, a }: { title: string; name: string; email: string; refLabel: string; refUrl: string | null; refPrivate: boolean; a: Arrival }) {
  const said = !a ? 'Didn’t say “I’m here”'
    : `Said “I’m here” at ${clock(a.at)}${a.cleared ? ' (selfie and location deleted since)' : a.photoUrl ? '' : a.skipped === 'no-camera' ? ', without a photo (camera didn’t open)' : ', without a photo (skipped)'}`;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div><b>{title}: {name}</b> <span className="small muted">{email}</span></div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <Pic label={refLabel} url={refUrl} priv={refPrivate} />
        <Pic label="“I’m here” selfie" url={a?.photoUrl ?? null} priv />
      </div>
      <div className="small">{said}</div>
      {a?.lat != null ? (
        <a className="small" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=18/${a.lat}/${a.lng}`}>
          Where{a.accuracy !== null ? ` (± ${a.accuracy} m)` : ''}
        </a>
      ) : null}
    </div>
  );
}

/** `hideActions`: inside a ticket, whose own buttons write the refund or release into its history. */
export function MeetUp({ id, say, onChanged, hideActions = false }: { id: string; say: (m: string) => void; onChanged: () => void; hideActions?: boolean }) {
  const [m, setM] = useState<Meet | null>(null);
  const load = useCallback(() => { api<Meet>('GET', `/admin/bookings/${id}/meet`).then(setM).catch((e) => say((e as Error).message)); }, [id, say]);
  useEffect(load, [load]);
  if (!m) return <p className="muted small">Loading…</p>;
  const waiting = !hideActions && m.status === 'confirmed' && m.pay === 'held' && m.started;
  const act = async (path: string, ask: string, done: string) => {
    if (!confirm(ask)) return;
    try { await api('POST', `/admin/bookings/${m.id}/${path}`); say(done); load(); onChanged(); } catch (e) { say((e as Error).message); }
  };
  return (
    <div className="card" style={{ display: 'grid', gap: 14, background: 'var(--cream)', boxShadow: 'none' }}>
      <div className="small">
        <b>{m.act}</b> · {m.when}{m.place ? ` · ${m.place}` : ''} · payment {m.pay}
        {m.codeAttempts ? ` · ${m.codeAttempts} wrong code${m.codeAttempts === 1 ? '' : 's'} entered` : ''}
      </div>
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 24 }}>
        <Side title="Customer" name={m.customer.name} email={m.customer.email} refLabel="Verified photo (ID check)" refUrl={m.customer.verifiedPhotoUrl} refPrivate a={m.customer.arrival} />
        <Side title="Companion" name={m.companion.name} email={m.companion.email} refLabel="Profile photo" refUrl={m.companion.photoUrl} refPrivate={false} a={m.companion.arrival} />
      </div>
      <div className="small muted">
        {m.apartMetres !== null ? `Their “I’m here” locations were about ${m.apartMetres} m apart. ` : ''}
        Selfies and locations are deleted {m.keepDays} days after the meet-up.
      </div>
      {m.reports.map((r) => (
        <div key={r.id} className="small"><b>{r.reason}</b> · reported by {r.reporter} · {when(r.created_at)}{r.status === 'resolved' ? ' · resolved' : ''}</div>
      ))}
      {waiting ? (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn red" onClick={() => void act('refund', `Refund ${eur(m.total)} to ${m.customer.email} and cancel the booking?`, 'Refunded to the customer.')}>Refund customer</button>
          <button className="btn green" onClick={() => void act('release', `Pay ${m.companion.name} ${eur(m.subtotal)} for this meet-up without the code? ${m.customer.email} is charged ${eur(m.total)}.`, 'Paid to the companion.')}>Pay companion</button>
          <span className="small muted">The meet code was never entered. Decide from the selfies and the reports.</span>
        </div>
      ) : null}
    </div>
  );
}
