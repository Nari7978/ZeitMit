// Admin → a person's page: everything about one customer or companion in one place. What they wrote in their profile,
// their companion listing and money, the record of their ID check (who checked, when, which document, what was
// confirmed: the ID photos themselves are deleted after the decision), bookings, how safe others felt with them,
// their tickets, and the actions (open a ticket, warn, remove the listing, suspend, delete). Opened by clicking a name
// in Users, ID checks, Companion reviews, Bookings or Tickets.
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, eur, photoSrc, when } from './api';
import { type Ctx } from './shared';

type Check = {
  kind: 'customer' | 'companion'; decision: 'approved' | 'rejected'; at: number; reason: string | null;
  docType: string | null; document: string | null; confirmed: string[]; confirmedText: string; by: string | null;
};
type Companion = {
  id: string; name: string; ageValue: number | null; pron?: string; g: 'w' | 'm' | 'nb'; area: string; rate: number; tagline: string; bio: string; status: string;
  interests: string[]; langs: [string, string][]; acts: string[]; ok: string[]; okVideo: string[]; photoUrl: string | null; gallery: string[];
  rating: number | null; reviews: number; createdAt: number; freeNowUntil: number | null;
  money: { available: number; pending: number; requested: number; paid: number; earned: number } | null; payoutAccount: string | null;
};
type PersonData = {
  id: string; email: string; name: string; role: string; admin: boolean; suspended: boolean; createdAt: number; lang: 'en' | 'de';
  avatarUrl: string | null; verifiedPhotoUrl: string | null;
  profile: { bio: string; gender: 'w' | 'm' | 'nb' | null; age: number | null; ageConfirmed: boolean; languages: string[]; interests: string[]; lookingFor: { gender: 'any' | 'w' | 'm' | 'nb'; maxRate: number } };
  credit: number; idStatus: 'none' | 'pending' | 'approved' | 'rejected'; idNote: string | null; warnings: number; warnedAt: number | null;
  companion: Companion | null;
  idChecks: Check[];
  bookings: { asCustomer: number; asCompanion: number; recent: { id: string; act: string; video: boolean; when: string; role: 'customer' | 'companion'; other: { id: string; name: string }; status: string; payStatus: string; amount: number }[] };
  safety: { reports60: number; reportsTotal: number; reportsSent: number; respect: number | null; answers: number; unsafe: number; blockedBy: number };
  tickets: { id: string; number: string; subject: string; status: string; role: 'raised' | 'about'; createdAt: number }[];
};

const GENDER: Record<string, string> = { w: 'Woman', m: 'Man', nb: 'Non-binary' };
const LOOKING: Record<string, string> = { any: 'Companions of any gender', w: 'Women', m: 'Men', nb: 'Non-binary companions' };
const ACT: Record<string, string> = {
  date: 'Date', plusone: 'Plus-one', family: 'Meet the family', call: 'Video date', coffee: 'Coffee', dinner: 'Dinner', walks: 'City walks',
  movies: 'Movies', gaming: 'Gaming', shopping: 'Shopping', sports: 'Sports',
};
const STATUS_TONE: Record<string, string> = {
  completed: 'var(--butter)', confirmed: 'var(--mint-soft)', pending: 'var(--amber-soft)', cancelled: 'var(--red-soft)', rejected: 'var(--red-soft)', expired: 'var(--cream)', conflicted: 'var(--cream)',
};
const TICKET_TONE: Record<string, [string, string]> = {
  new: ['New', 'var(--lilac)'], open: ['Open', 'var(--mint-soft)'], waiting: ['Waiting on customer', 'var(--amber-soft)'], resolved: ['Resolved', '#eeeeee'],
};
const month = (u: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', month: 'short', year: 'numeric' }).format(new Date(u * 1000));
const day = (u: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(u * 1000));
const first = (name: string) => name.trim().split(/\s+/)[0] || 'them';

const chip = (label: string, bg: string, color?: string) => (
  <span style={{ background: bg, color, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</span>
);
const card: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 };
const label: CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--gray)' };
const Row = ({ k, v, bad }: { k: string; v: ReactNode; bad?: boolean }) => (
  <div className="kv"><span className="muted">{k}</span><b style={{ textAlign: 'right', color: bad ? '#b3263f' : undefined }}>{v}</b></div>
);
const Field = ({ k, children }: { k: string; children: ReactNode }) => <div><div style={label}>{k}</div>{children}</div>;
const Pic = ({ url, priv, alt, w = 84, h = 104 }: { url: string; priv?: boolean; alt: string; w?: number; h?: number }) => (
  <a href={photoSrc(url, priv)} target="_blank" rel="noreferrer"><img src={photoSrc(url, priv)} alt={alt} style={{ width: w, height: h, objectFit: 'cover', borderRadius: 12, border: '2px solid var(--ink)', display: 'block', background: 'var(--cream)' }} /></a>
);

export function Person({ id, say, refresh, back, backLabel, openPerson, openTicket }: Ctx & {
  id: string; back: () => void; backLabel: string; openPerson: (id: string) => void; openTicket: (id: string) => void;
}) {
  const [p, setP] = useState<PersonData | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<PersonData>('GET', `/admin/users/${id}`).then(setP).catch((e) => { if ((e as { status?: number }).status === 404) setMissing(true); else say((e as Error).message); });
  }, [id, say]);
  useEffect(load, [load]);
  const crumb = <div className="crumb"><button onClick={back}>← {backLabel}</button></div>;
  if (missing) return <>{crumb}<p className="muted">This account doesn’t exist any more.</p></>;
  if (!p) return <>{crumb}<p className="muted">Loading…</p></>;

  const c = p.companion;
  const shown = (c?.status === 'approved' && c.name) || p.name || p.email;
  const who = first(shown.includes('@') ? 'them' : shown);
  const latest = p.idChecks[0] ?? null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); load(); refresh(); } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  };
  const newTicket = () => void run(async () => {
    const r = await api<{ id: string }>('POST', '/admin/tickets', { subject: `About ${shown}`, category: 'account', priority: 'normal', email: p.email });
    openTicket(r.id);
  });
  const warn = () => {
    if (!confirm(`Send ${shown} a warning? They get a notification: “We received a report about you. Please keep to our community guidelines…”`)) return;
    void run(async () => { say((await api<{ done: string }>('POST', `/admin/users/${p.id}/warn`)).done); });
  };
  const suspend = () => {
    const s = !p.suspended;
    if (s && !confirm(`Suspend ${shown}? They’re logged out and can’t use ZeitMit until you reactivate them.`)) return;
    void run(async () => { await api('POST', `/admin/users/${p.id}/suspend`, { suspended: s }); say(s ? `${shown} suspended.` : `${shown} reactivated.`); });
  };
  const removeListing = () => {
    if (!confirm(`Remove ${shown}’s companion listing?\n\nTheir profile disappears from the app and open bookings are cancelled and refunded. Their account, earnings and payout history stay. They can apply again.`)) return;
    void run(async () => { const r = await api<{ refunded: number }>('DELETE', `/admin/companions/${p.id}`); say(`Listing removed${r.refunded ? `, ${r.refunded} booking(s) refunded` : ''}.`); });
  };
  const remove = () => {
    const typed = prompt(`Delete ${p.email} permanently?\n\nThis removes the account and everything linked to it: profile, companion listing, bookings, chats, reviews, photos, the ID check record and the requests they sent. Open bookings are cancelled and refunded. It can’t be undone.\n\nType DELETE to confirm.`);
    if (typed?.trim().toUpperCase() !== 'DELETE') return;
    void (async () => {
      setBusy(true);
      const del = (force: boolean) => api<{ refunded: number }>('DELETE', `/admin/users/${p.id}${force ? '?force=1' : ''}`);
      try {
        let r: { refunded: number };
        try {
          r = await del(false);
        } catch (e) {
          if ((e as { code?: string }).code !== 'unpaid' || !confirm(`${(e as Error).message}\n\nPay or reject it under Payouts first. Delete anyway?`)) throw e;
          r = await del(true);
        }
        say(`${p.email} deleted${r.refunded ? `, ${r.refunded} booking(s) refunded` : ''}.`);
        refresh();
        back();
      } catch (e) {
        say((e as Error).message);
      } finally {
        setBusy(false);
      }
    })();
  };

  const idChip = p.idStatus === 'approved' ? chip('✓ ID checked', 'var(--mint-soft)') : p.idStatus === 'pending' ? chip('ID check waiting', 'var(--amber-soft)', '#8a5300')
    : p.idStatus === 'rejected' ? chip('ID check not approved', 'var(--red-soft)', '#b3263f') : chip('ID not checked', '#eeeeee');
  const listingChip = c ? (c.status === 'approved' ? chip('Listing live', 'var(--mint-soft)') : c.status === 'pending' ? chip('Application waiting', 'var(--amber-soft)', '#8a5300') : chip('Listing removed or rejected', '#eeeeee')) : null;
  const avatar = c?.photoUrl ?? p.avatarUrl;
  const btn = (text: string, onClick: () => void, style: CSSProperties = {}) => <button className="btn" disabled={busy} onClick={onClick} style={style}>{text}</button>;
  const ageText = c?.ageValue ?? p.profile.age;

  return (
    <>
      {crumb}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 16, margin: '8px 0 18px' }}>
        <div className="row" style={{ gap: 16, flexWrap: 'nowrap', minWidth: 0 }}>
          {avatar
            ? <a href={photoSrc(avatar)} target="_blank" rel="noreferrer" style={{ flex: 'none' }}><img src={photoSrc(avatar)} alt="" style={{ width: 76, height: 76, borderRadius: 24, border: '2px solid var(--ink)', objectFit: 'cover', display: 'block' }} /></a>
            : <div aria-hidden="true" className="display" style={{ width: 76, height: 76, flex: 'none', borderRadius: 24, border: '2px solid var(--ink)', background: c ? 'var(--lilac)' : 'var(--blush)', display: 'grid', placeItems: 'center', fontSize: 34, fontWeight: 800 }}>{(shown[0] ?? '?').toUpperCase()}</div>}
          <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
            <h1 style={{ fontSize: 32, margin: 0 }}>{shown}{c && p.name && p.name !== shown ? <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 16, fontWeight: 600, color: 'var(--gray)', letterSpacing: 0 }}> · account name {p.name}</span> : null}</h1>
            <div className="small muted" style={{ overflowWrap: 'anywhere' }}>
              {[p.admin ? 'Admin' : c ? 'Companion' : 'Customer', ageText ? String(ageText) : null, c?.area || null, `joined ${month(p.createdAt)}`, p.email, `uses the app in ${p.lang === 'de' ? 'German' : 'English'}`].filter(Boolean).join(' · ')}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {listingChip}
              {idChip}
              {p.suspended ? chip('Suspended', 'var(--red-soft)', '#b3263f') : chip('Active', 'var(--mint-soft)')}
              {p.safety.reports60 ? chip(`${p.safety.reports60} report${p.safety.reports60 === 1 ? '' : 's'} in 60 days`, 'var(--red-soft)', '#b3263f') : null}
              {p.credit ? chip(`${eur(p.credit)} gift credit`, 'var(--butter)') : null}
            </div>
          </div>
        </div>
        {!p.admin ? (
          <div className="row" style={{ gap: 10 }}>
            {btn('Open a ticket', newTicket)}
            {btn('Send a warning', warn)}
            {c && c.status !== 'rejected' ? btn('Remove listing', removeListing) : null}
            {btn(p.suspended ? 'Reactivate' : 'Suspend', suspend, p.suspended ? {} : { background: 'var(--red)', color: 'var(--white)' })}
            {btn('Delete account', remove, { color: '#b3263f' })}
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
        <div style={{ flex: '2 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {c ? (
            <section className="card" style={card}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 18 }}>Companion listing</h2>
                <span><b>{eur(c.rate * 100)}/h</b> · {GENDER[c.g] ?? c.g}{c.pron ? ` (${c.pron})` : ''}{c.rating ? ` · ${c.rating}★ from ${c.reviews} reviews` : ''}</span>
              </div>
              {c.tagline ? <b style={{ fontSize: 15 }}>“{c.tagline}”</b> : null}
              <p style={{ margin: 0, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{c.bio ? `“${c.bio}”` : <span className="muted">No about text.</span>}</p>
              <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                {c.photoUrl ? <Pic url={c.photoUrl} alt={`${c.name}’s profile photo`} /> : null}
                {c.gallery.map((u, i) => <Pic key={u} url={u} alt={`${c.name}’s photo ${i + 2}`} />)}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '10px 18px' }}>
                <Field k="Activities">{c.acts.map((a) => ACT[a] ?? a).join(', ') || '—'}</Field>
                <Field k="Languages">{c.langs.map(([l, lv]) => `${l} (${lv.toLowerCase()})`).join(', ') || '—'}</Field>
                <Field k="OK with">{c.ok.join(', ') || 'Nothing extra'}</Field>
                {c.acts.includes('call') ? <Field k="On video dates OK with">{c.okVideo.join(', ') || 'Nothing extra'}</Field> : null}
                <Field k="Interests">{c.interests.join(', ') || '—'}</Field>
                <Field k="Applied">{day(c.createdAt)}</Field>
              </div>
            </section>
          ) : null}

          {!c || p.profile.bio || p.profile.gender || p.profile.age || p.profile.languages.length || p.profile.interests.length ? (
          <section className="card" style={card}>
            <h2 style={{ fontSize: 18 }}>{c ? `What ${who} wrote as a customer` : `What ${who} wrote in their profile`}</h2>
            {p.profile.bio ? <p style={{ margin: 0, lineHeight: 1.55, whiteSpace: 'pre-wrap', fontSize: 15 }}>“{p.profile.bio}”</p> : <span className="muted">No about text.</span>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '10px 18px' }}>
              <Field k="Gender">{p.profile.gender ? GENDER[p.profile.gender] : 'Not given'}</Field>
              <Field k="Age">{p.profile.age ? `${p.profile.age}` : 'Not given'}{p.profile.ageConfirmed ? ' (18+ confirmed at sign-up)' : ''}</Field>
              <Field k="Languages">{p.profile.languages.join(', ') || 'Not given'}</Field>
              <Field k="Looking for">{LOOKING[p.profile.lookingFor.gender] ?? 'Anyone'}{p.profile.lookingFor.maxRate < 60 ? `, up to ${eur(p.profile.lookingFor.maxRate * 100)}/h` : ''}</Field>
            </div>
            {p.profile.interests.length ? (
              <div><div style={{ ...label, marginBottom: 6 }}>Interests</div><div className="row" style={{ gap: 6 }}>{p.profile.interests.map((x) => <span key={x} className="pill" style={{ margin: 0 }}>{x}</span>)}</div></div>
            ) : null}
          </section>
          ) : null}

          <section className="card" style={{ ...card, padding: '16px 10px 8px', overflowX: 'auto' }}>
            <h2 style={{ fontSize: 18, margin: '0 8px' }}>Bookings <span className="count">{[p.bookings.asCustomer ? `${p.bookings.asCustomer} as customer` : null, p.bookings.asCompanion ? `${p.bookings.asCompanion} as companion` : null].filter(Boolean).join(' · ') || 'none yet'}</span></h2>
            {p.bookings.recent.length ? (
              <table style={{ minWidth: 560 }}>
                <thead><tr><th>When</th><th>What</th><th>With</th><th>Status</th><th>{p.bookings.asCompanion && !p.bookings.asCustomer ? 'Earned' : 'Paid · earned'}</th></tr></thead>
                <tbody>{p.bookings.recent.map((b) => (
                  <tr key={b.id}>
                    <td>{b.when}</td>
                    <td>{b.act}</td>
                    <td><button className="link" style={{ fontWeight: 600 }} onClick={() => openPerson(b.other.id)}>{b.other.name}</button><div className="small muted">{b.role === 'customer' ? 'their companion' : 'their customer'}</div></td>
                    <td><span className="status" style={{ background: STATUS_TONE[b.status] ?? 'var(--cream)' }}>{b.status[0].toUpperCase() + b.status.slice(1)}</span>{b.payStatus === 'refunded' ? <div className="small muted">refunded</div> : null}</td>
                    <td>{eur(b.amount)}<div className="small muted">{b.role === 'customer' ? 'paid' : 'earned'}</div></td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="muted" style={{ margin: '0 8px 8px' }}>No paid bookings yet.</p>}
          </section>

          <section className="card" style={card}>
            <h2 style={{ fontSize: 18 }}>Tickets</h2>
            {p.tickets.length ? p.tickets.map((t) => (
              <div key={t.id} className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
                <button className="link" style={{ fontWeight: 600, fontSize: 14 }} onClick={() => openTicket(t.id)}>{t.number} · {t.subject}</button>
                <span className="row" style={{ gap: 6 }}><span className="small muted">{t.role === 'raised' ? 'raised by them' : 'about them'}</span>{chip(TICKET_TONE[t.status]?.[0] ?? t.status, TICKET_TONE[t.status]?.[1] ?? '#eeeeee')}</span>
              </div>
            )) : <span className="muted">None.</span>}
          </section>
        </div>

        <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card" style={card}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ fontSize: 18 }}>ID check</h2>
              {p.idStatus === 'approved' ? chip('Approved', 'var(--mint-soft)') : p.idStatus === 'pending' ? chip('Waiting', 'var(--amber-soft)', '#8a5300') : p.idStatus === 'rejected' ? chip('Not approved', 'var(--red-soft)', '#b3263f') : chip('Not checked', '#eeeeee')}
            </div>
            {p.verifiedPhotoUrl ? (
              <div className="row" style={{ gap: 12, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div style={{ flex: 'none' }}><Pic url={p.verifiedPhotoUrl} priv alt="Verified photo" w={96} h={120} /></div>
                <div style={{ display: 'grid', gap: 4 }}><b>Verified photo</b><span className="small muted" style={{ lineHeight: 1.45 }}>The selfie from the ID check. Companions {who} books see it, to know who is coming.</span></div>
              </div>
            ) : null}
            {latest ? (
              <div style={{ borderTop: p.verifiedPhotoUrl ? '1px solid var(--hair)' : undefined, paddingTop: p.verifiedPhotoUrl ? 10 : 0, display: 'grid', gap: 4 }}>
                <Row k={latest.decision === 'approved' ? 'Checked by' : 'Rejected by'} v={latest.by ?? 'an admin (account deleted)'} />
                <Row k="When" v={when(latest.at)} />
                {latest.document ? <Row k="Document" v={latest.document} /> : null}
                {latest.confirmedText ? <Row k="Confirmed" v={latest.confirmedText} /> : null}
                {latest.reason ? <Row k="They were told" v={latest.reason} /> : null}
                <Row k="For" v={latest.kind === 'companion' ? 'Companion application' : 'Booking as a customer'} />
              </div>
            ) : p.idStatus === 'pending' ? <span className="small muted">Waiting for your check under ID checks.</span>
              : p.idStatus === 'approved' ? <span className="small muted">{c ? 'Checked when they applied, ' : 'Approved '}before ZeitMit kept a record of each check.</span>
                : <span className="small muted">Not checked yet. Customers check their ID before their first booking.</span>}
            {p.idChecks.length > 1 ? (
              <div className="small muted" style={{ display: 'grid', gap: 2 }}>
                <b style={{ color: 'var(--gray)' }}>Earlier</b>
                {p.idChecks.slice(1).map((k) => <span key={k.at}>{k.decision === 'approved' ? 'Approved' : 'Rejected'} {day(k.at)}{k.by ? ` by ${k.by}` : ''}{k.reason ? `: ${k.reason}` : ''}</span>)}
              </div>
            ) : null}
            <p className="small muted" style={{ margin: 0, lineHeight: 1.45, background: 'var(--cream)', borderRadius: 10, padding: '8px 10px' }}>ID photos are deleted right after each check, as data protection law and our privacy notice require. This record is kept instead.</p>
          </section>

          <section className="card" style={card}>
            <h2 style={{ fontSize: 18 }}>Safety</h2>
            <div style={{ display: 'grid', gap: 4 }}>
              <Row k="Reports about them (60 days)" v={p.safety.reports60 ? `${p.safety.reports60}${p.safety.reportsTotal > p.safety.reports60 ? ` (${p.safety.reportsTotal} in all)` : ''}` : p.safety.reportsTotal ? `None (${p.safety.reportsTotal} earlier)` : 'None'} bad={!!p.safety.reports60} />
              <Row k="Respect from others" v={p.safety.respect !== null ? `${p.safety.respect}★ (${p.safety.answers} answer${p.safety.answers === 1 ? '' : 's'})` : 'No answers yet'} />
              <Row k="Didn’t feel safe with them" v={p.safety.unsafe} bad={!!p.safety.unsafe} />
              <Row k="Blocked by" v={p.safety.blockedBy ? `${p.safety.blockedBy} ${p.safety.blockedBy === 1 ? 'person' : 'people'}` : 'Nobody'} />
              <Row k="Reports they sent" v={p.safety.reportsSent} />
              <Row k="Warnings sent" v={p.warnings ? `${p.warnings}${p.warnedAt ? ` (last ${day(p.warnedAt)})` : ''}` : 'None'} bad={!!p.warnings} />
            </div>
          </section>

          {c?.money ? (
            <section className="card" style={card}>
              <h2 style={{ fontSize: 18 }}>Money</h2>
              <div style={{ display: 'grid', gap: 4 }}>
                <Row k="Earned in total" v={eur(c.money.earned)} />
                <Row k="Paid out" v={eur(c.money.paid)} />
                {c.money.requested ? <Row k="Payout on its way" v={eur(c.money.requested)} /> : null}
                <Row k="Available now" v={eur(c.money.available)} />
                {c.money.pending ? <Row k="Becomes available later" v={eur(c.money.pending)} /> : null}
                <Row k="Payout account" v={c.payoutAccount ?? 'Not added yet'} />
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** A name that opens the person's page. */
export function PersonLink({ id, name, open, style }: { id: string | null | undefined; name: string; open: (id: string) => void; style?: CSSProperties }) {
  if (!id) return <span style={style}>{name}</span>;
  return <button className="link" style={{ fontSize: 'inherit', fontWeight: 'inherit', textDecoration: 'none', borderBottom: '1.5px solid currentColor', ...style }} onClick={(e) => { e.stopPropagation(); open(id); }}>{name}</button>;
}
