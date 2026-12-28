import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, eur, photoSrc, session, when } from './api';
import { PhotoLink } from './photo';
import { CallLog } from './CallLog';
import { LiveNow } from './Live';
import { ProfileChanges } from './ProfileChanges';
import { MeetUp } from './MeetUp';
import { Tickets } from './Tickets';
import { Person, PersonLink } from './Person';
import { Website } from './Website';
import { Jobs } from './Jobs';
import { Sos } from './Sos';
import type { Ctx } from './shared';

type Page = 'overview' | 'live' | 'tickets' | 'sos' | 'ids' | 'companions' | 'changes' | 'bookings' | 'payouts' | 'reviews' | 'users' | 'website' | 'jobs' | 'errors' | 'call' | 'person';
type Stats = {
  users: number; companions: number; pendingCompanions: number; bookings: number; heldCents: number; openReports: number; sos: number; pendingIds: number; pendingPayouts: number; openFeedback: number;
  /** Support desk: tickets that need the team (new or open), and the urgent ones among those not resolved. */
  openTickets: number; urgentTickets: number;
  /** Companions with profile changes waiting for review; requests ringing plus video dates on now. */
  pendingChanges: number; live: number;
  /** Contact messages from the website nobody has marked done. */
  siteNew: number;
  /** Account deletions to carry out (GDPR: within a month), emails sent today (the email plan's daily limit), app errors this week. */
  pendingDeletions: number; emailsToday: number; appErrors7d: number;
  /** Job applications nobody has looked at yet. */
  newApplications?: number;
  /** SOS not closed yet (not "safe", ticket not resolved). */
  openSos?: number;
  /** The last 7 days, from sign-up to a finished meet-up. */
  funnel7d: { signups: number; idChecks: number; requests: number; paid: number; completed: number };
};

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function App() {
  const [token, setToken] = useState(session.get());
  // Two-step login isn't set up yet (right after login, or an admin route said so): show its setup page.
  const [setup2fa, setSetup2fa] = useState(false);
  const [page, setPage] = useState<Page>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // A video date's call log, opened from Bookings or Live now (and back there).
  const [call, setCall] = useState<{ id: string; from: Page } | null>(null);
  // The ticket open under Tickets (kept here, so it's still open after its booking's call log).
  const [ticket, setTicket] = useState<string | null>(null);
  // A person's page, opened from a name, and the page to go back to.
  const [person, setPerson] = useState<{ id: string; from: Page } | null>(null);
  const say = useCallback((m: string) => {
    clearTimeout(toastTimer);
    setToast(m);
    toastTimer = setTimeout(() => setToast(null), 3000);
  }, []);
  const loadStats = useCallback(() => {
    api<Stats>('GET', '/admin/stats').then(setStats).catch((e) => { say(e.message); if (!session.get()) setToken(null); });
  }, [say]);
  useEffect(() => { if (token && !setup2fa) loadStats(); }, [token, setup2fa, loadStats]);
  useEffect(() => {
    const out = () => { setToken(null); setSetup2fa(false); };
    const need = () => setSetup2fa(true);
    window.addEventListener('zeitmit:logout', out);
    window.addEventListener('zeitmit:2fa', need);
    return () => { window.removeEventListener('zeitmit:logout', out); window.removeEventListener('zeitmit:2fa', need); };
  }, []);

  if (!token) return <Login onIn={(t, setup) => { session.set(t); setSetup2fa(setup); setToken(t); }} />;
  if (setup2fa) return <TwoStepSetup onDone={(t) => { session.set(t); setToken(t); setSetup2fa(false); }} onLogout={() => { session.set(null); setToken(null); setSetup2fa(false); }} />;

  const nav: [Page, string, number?][] = [
    ['overview', 'Overview'],
    ['live', 'Live now', stats?.live],
    ['tickets', 'Tickets', stats?.openTickets],
    ['sos', 'SOS', stats?.openSos],
    ['ids', 'ID checks', stats?.pendingIds],
    ['companions', 'Companion reviews', stats?.pendingCompanions],
    ['changes', 'Profile changes', stats?.pendingChanges],
    ['bookings', 'Bookings & payments'],
    ['payouts', 'Payouts', stats?.pendingPayouts],
    ['reviews', 'Reviews'],
    ['users', 'Users', stats?.pendingDeletions],
    ['website', 'Website'],
    ['jobs', 'Jobs', stats?.newApplications],
    ['errors', 'App errors'],
  ];
  const ctx = { say, refresh: loadStats };
  const openCall = (id: string) => { setCall({ id, from: page === 'call' ? call?.from ?? 'bookings' : page }); setPage('call'); window.scrollTo(0, 0); };
  const openPerson = (id: string) => { setPerson({ id, from: page === 'person' ? person?.from ?? 'users' : page === 'call' ? call?.from ?? 'bookings' : page }); setPage('person'); window.scrollTo(0, 0); };
  const openTicketPage = (id: string) => { setTicket(id); setPage('tickets'); window.scrollTo(0, 0); };
  const shown = page === 'call' ? call?.from ?? 'bookings' : page === 'person' ? person?.from ?? 'users' : page;
  return (
    <div className="shell">
      <nav className="side">
        <div className="logo display">zeitmit<span>!</span> admin</div>
        {nav.map(([k, l, n]) => (
          <button key={k} className={shown === k ? 'on' : ''} onClick={() => { if (k === 'tickets') setTicket(null); setPage(k); }}>
            {l}
            {n ? <span className="badge" title={k === 'tickets' && stats?.urgentTickets ? `${stats.urgentTickets} urgent` : undefined} style={k === 'tickets' && stats?.urgentTickets ? { outline: '2px solid var(--sun)' } : undefined}>{n}</span> : null}
          </button>
        ))}
        <div className="foot">
          <span>Reports, SOS, safety feedback, flagged chats, payment problems and messages arrive under Tickets. SOS also has its own page.</span>
          <span>Changes apply immediately.</span>
          <button onClick={() => {
            if (!window.confirm('Make new recovery codes for two-step login? The old ones stop working.')) return;
            api<{ recoveryCodes: string[] }>('POST', '/admin/2fa/recovery-codes')
              .then((r) => window.prompt('Your new recovery codes. Copy them somewhere safe; each works once:', r.recoveryCodes.join('  ')))
              .catch((e) => say(e.message));
          }}>New recovery codes</button>
          <button onClick={() => { session.set(null); setToken(null); }}>Log out</button>
        </div>
      </nav>
      <main className="main">
        {page === 'overview' && <Overview stats={stats} go={setPage} />}
        {page === 'live' && <LiveNow {...ctx} openCall={openCall} openTicket={(id) => { setTicket(id); setPage('tickets'); window.scrollTo(0, 0); }} />}
        {page === 'tickets' && <Tickets {...ctx} open={ticket} setOpen={(id) => { setTicket(id); window.scrollTo(0, 0); }} openCall={openCall} openPerson={openPerson} />}
        {page === 'person' && person ? (
          <Person key={person.id} {...ctx} id={person.id} back={() => setPage(person.from)} openPerson={openPerson} openTicket={openTicketPage}
            backLabel={person.from === 'tickets' && ticket ? 'Back to the ticket' : nav.find(([k]) => k === person.from)?.[1] ?? 'Back'} />
        ) : null}
        {page === 'changes' && <ProfileChanges {...ctx} />}
        {page === 'call' && call ? (
          <CallLog key={call.id} {...ctx} id={call.id} back={() => setPage(call.from)} backLabel={call.from === 'tickets' && ticket ? 'Back to the ticket' : nav.find(([k]) => k === call.from)?.[1] ?? 'Back'} />
        ) : null}
        {page === 'ids' && <IdChecks {...ctx} openPerson={openPerson} />}
        {page === 'companions' && <Companions {...ctx} openPerson={openPerson} />}
        {page === 'bookings' && <Bookings {...ctx} openCall={openCall} openPerson={openPerson} />}
        {page === 'payouts' && <Payouts {...ctx} />}
        {page === 'reviews' && <Reviews {...ctx} />}
        {page === 'users' && <Users {...ctx} openPerson={openPerson} />}
        {page === 'website' && <Website {...ctx} />}
        {page === 'jobs' && <Jobs {...ctx} />}
        {page === 'sos' && <Sos {...ctx} openTicket={openTicketPage} openPerson={openPerson} />}
        {page === 'errors' && <AppErrors {...ctx} />}
      </main>
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}

type LoginStep = { token?: string; needTotp?: boolean; ticket?: string; setup2fa?: boolean; user: { role: string } };

/** Email → emailed code → (once two-step login is on) the authenticator code or a recovery code. */
function Login({ onIn }: { onIn: (token: string, setup2fa: boolean) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const [step, setStep] = useState<'email' | 'code' | 'totp'>('email');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form className="card" onSubmit={(e) => {
        e.preventDefault();
        if (step === 'email') void run(async () => { await api('POST', '/auth/request-code', { email }); setStep('code'); });
        else if (step === 'code') void run(async () => {
          const r = await api<LoginStep>('POST', '/auth/verify', { email, code, admin: true });
          if (r.needTotp && r.ticket) { setTicket(r.ticket); setCode(''); setStep('totp'); return; }
          if (!r.token) throw new Error('Login failed. Please try again.');
          onIn(r.token, !!r.setup2fa);
        });
        else void run(async () => {
          const r = await api<{ token: string; recoveryLeft?: number }>('POST', '/auth/totp', { ticket, code });
          if (r.recoveryLeft !== undefined) window.alert(`Recovery code used. ${r.recoveryLeft} left. Make new ones under Two-step login if you're running low.`);
          onIn(r.token, false);
        });
      }}>
        <h1 className="display" style={{ fontSize: 30 }}>zeitmit<span style={{ color: 'var(--pink)' }}>!</span> admin</h1>
        {step === 'email' ? (
          <>
            <label className="small" htmlFor="email">Admin email</label>
            <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </>
        ) : step === 'code' ? (
          <>
            <label className="small" htmlFor="code">6-digit code sent to {email}</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required />
          </>
        ) : (
          <>
            <label className="small" htmlFor="totp">Code from your authenticator app (or a recovery code)</label>
            <input id="totp" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-Z-]/g, '').slice(0, 11))} required />
          </>
        )}
        {err ? <div className="err">{err}</div> : null}
        <button className="btn dark" disabled={busy}>{busy ? 'Please wait…' : step === 'email' ? 'Send code' : step === 'code' ? 'Continue' : 'Log in'}</button>
        {step === 'totp' ? <button type="button" className="btn" onClick={() => { setStep('email'); setCode(''); setTicket(null); setErr(null); }}>Start again</button> : null}
      </form>
    </div>
  );
}

/** Turning on two-step login: a key for the authenticator app, its first code, then one-time recovery codes. */
function TwoStepSetup({ onDone, onLogout }: { onDone: (token: string) => void; onLogout: () => void }) {
  const [key, setKey] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [done, setDone] = useState<{ codes: string[]; token: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const grouped = key ? key.secret.replace(/(.{4})/g, '$1 ').trim() : '';
  return (
    <div className="login">
      <div className="card" style={{ maxWidth: 520, display: 'grid', gap: 12 }}>
        <h1 className="display" style={{ fontSize: 26 }}>Two-step login</h1>
        {done ? (
          <>
            <p>Two-step login is on. Save these recovery codes somewhere safe (a password manager, or printed). Each one works once if you lose your phone.</p>
            <ol style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 16, lineHeight: 1.7, margin: 0, paddingLeft: 24 }}>
              {done.codes.map((c) => <li key={c}>{c}</li>)}
            </ol>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(done.codes.join('\n'))}>Copy codes</button>
              <button type="button" className="btn dark" onClick={() => onDone(done.token)}>I saved them, continue</button>
            </div>
          </>
        ) : !key ? (
          <>
            <p>The admin panel shows ID documents and payout details, so it needs a second step at login: a code from an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator, 2FAS or Aegis (all free).</p>
            {err ? <div className="err">{err}</div> : null}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn dark" disabled={busy} onClick={() => void run(async () => setKey(await api<{ secret: string; uri: string }>('POST', '/admin/2fa/setup')))}>{busy ? 'Please wait…' : 'Set it up'}</button>
              <button type="button" className="btn" onClick={onLogout}>Log out</button>
            </div>
          </>
        ) : (
          <form style={{ display: 'grid', gap: 10 }} onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await api<{ recoveryCodes: string[]; token: string }>('POST', '/admin/2fa/enable', { code });
              setDone({ codes: r.recoveryCodes, token: r.token });
            });
          }}>
            <p><b>1.</b> In your authenticator app, add an account and type in this key (or, on the phone with the app, <a href={key.uri}>open it in the app</a>):</p>
            <code style={{ fontSize: 18, letterSpacing: 1, background: 'var(--cream)', padding: '10px 12px', borderRadius: 10, overflowWrap: 'anywhere' }}>{grouped}</code>
            <label className="small" htmlFor="first"><b>2.</b> Enter the 6-digit code the app shows</label>
            <input id="first" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required />
            {err ? <div className="err">{err}</div> : null}
            <button className="btn dark" disabled={busy}>{busy ? 'Please wait…' : 'Turn on two-step login'}</button>
          </form>
        )}
      </div>
    </div>
  );
}

function Overview({ stats, go }: { stats: Stats | null; go: (p: Page) => void }) {
  const tiles: [string, ReactNode, Page][] = stats ? [
    ['Ringing or on a video date now', stats.live, 'live'],
    ['ID checks waiting', stats.pendingIds, 'ids'],
    ['Profile changes waiting', stats.pendingChanges, 'changes'],
    ['Payouts to send', stats.pendingPayouts, 'payouts'],
    ['Companions waiting for review', stats.pendingCompanions, 'companions'],
    ['Open SOS', stats.openSos ?? 0, 'sos'],
    ['Urgent tickets: answer now', stats.urgentTickets, 'tickets'],
    ['Tickets that need you', stats.openTickets, 'tickets'],
    ['Money held now', eur(stats.heldCents), 'bookings'],
    ['Account deletions to carry out', stats.pendingDeletions, 'users'],
    ['Bookings', stats.bookings, 'bookings'],
    ['Live companions', stats.companions, 'companions'],
    ['Users', stats.users, 'users'],
    ['Emails sent today (free email plan: about 300 a day)', stats.emailsToday, 'overview'],
    ['App errors in the last 7 days', stats.appErrors7d, 'errors'],
  ] : [];
  return (
    <>
      <h1>Overview</h1>
      {!stats ? <p className="muted">Loading…</p> : (
        <div className="grid stats">
          {tiles.map(([l, n, p]) => (
            <button key={l} className="card stat" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => go(p)}>
              <div className="n">{n}</div>
              <div className="l">{l}</div>
            </button>
          ))}
        </div>
      )}
      {stats?.funnel7d ? (
        <div className="card" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Last 7 days</h2>
          <p className="small muted" style={{ marginTop: -6 }}>From sign-up to a finished meet-up, counted from the data ZeitMit keeps anyway (no tracking).</p>
          <div className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
            {([['Sign-ups', stats.funnel7d.signups], ['ID checks done', stats.funnel7d.idChecks], ['Booking requests', stats.funnel7d.requests], ['Paid', stats.funnel7d.paid], ['Meet-ups finished', stats.funnel7d.completed]] as const).map(([l, n]) => (
              <div key={l}><div style={{ fontSize: 26, fontWeight: 800 }}>{n}</div><div className="small muted">{l}</div></div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

type ClientError = { message: string; lastAt: number; count: number; fatal: number; people: number; screen: string; appVersion: string; platform: string; stack: string };

/** Errors the app ran into (last 30 days): the same error once, with how often and for how many people. */
function AppErrors({ say }: Ctx) {
  const [list, setList] = useState<ClientError[] | null>(null);
  useEffect(() => { api<ClientError[]>('GET', '/admin/client-errors').then(setList).catch((e) => say(e.message)); }, [say]);
  return (
    <>
      <h1>App errors</h1>
      <p className="muted">When a screen in the app crashes, the app sends a short report: the error, the screen, the app version and the phone type (no messages or photos). Kept 30 days.</p>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <div className="card"><p style={{ margin: 0 }}>No errors in the last 30 days.</p></div> : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map((e) => (
            <details key={e.message} className="card">
              <summary style={{ cursor: 'pointer', display: 'grid', gap: 4 }}>
                <b style={{ overflowWrap: 'anywhere' }}>{e.message}</b>
                <span className="small muted">{e.count}× · {e.people} {e.people === 1 ? 'person' : 'people'}{e.fatal ? ` · ${e.fatal} closed the app` : ''} · last {when(e.lastAt)} · {e.screen || 'unknown screen'} · app {e.appVersion || '?'} · {e.platform}</span>
              </summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12, margin: '10px 0 0' }}>{e.stack || 'No stack trace.'}</pre>
            </details>
          ))}
        </div>
      )}
    </>
  );
}

type DeletionRequest = { id: string; email: string; name: string; requestedAt: number; dueAt: number };

/** Accounts whose owners asked for deletion in the app: carry it out within the month (GDPR). */
function DeletionRequests({ say, openPerson }: Ctx & { openPerson: (id: string) => void }) {
  const [list, setList] = useState<DeletionRequest[] | null>(null);
  const load = useCallback(() => { api<DeletionRequest[]>('GET', '/admin/deletion-requests').then(setList).catch((e) => say(e.message)); }, [say]);
  useEffect(load, [load]);
  if (!list?.length) return null;
  const erase = async (r: DeletionRequest) => {
    if (!confirm(`Delete ${r.email} now, as they asked?\n\nTheir account and everything linked to it is removed; invoices are kept. They get a confirmation email.`)) return;
    try {
      await api('DELETE', `/admin/users/${r.id}?confirm=1`);
      say(`${r.email} deleted. They got a confirmation email.`);
    } catch (e) { say((e as Error).message); }
    load();
  };
  const days = (u: number) => Math.ceil((u - Date.now() / 1000) / 86400);
  return (
    <div className="card" style={{ marginBottom: 16, borderColor: 'var(--pink)' }}>
      <h2 style={{ marginTop: 0 }}>Deletion requests ({list.length})</h2>
      <p className="small muted" style={{ marginTop: -6 }}>These people deleted their account in the app. It is hidden already; erase the rest before the due date (GDPR: within one month).</p>
      <table>
        <thead><tr><th>Email</th><th>Asked</th><th>Due</th><th /></tr></thead>
        <tbody>{list.map((r) => (
          <tr key={r.id}>
            <td><PersonLink id={r.id} name={r.email} open={openPerson} /></td>
            <td>{when(r.requestedAt)}</td>
            <td style={{ color: days(r.dueAt) <= 7 ? '#b3263f' : undefined, fontWeight: days(r.dueAt) <= 7 ? 700 : undefined }}>{when(r.dueAt)} ({days(r.dueAt)} days)</td>
            <td><button className="btn red" onClick={() => void erase(r)}>Delete now</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** `selfieKind`: 'face' (a selfie of just the face, kept as their verified photo when approved) or 'id' (holding the ID, older apps). `check`: the decision's record. */
type IdCheck = {
  id: string; email: string; name: string; status: string; submittedAt: number | null; note: string | null; idPhotoUrl: string | null; selfieUrl: string | null;
  selfieKind: 'face' | 'id' | null; createdAt: number; age: number | null; gender: string | null; avatarUrl: string | null; bookings: number; check: CheckRecord | null;
};
type CheckRecord = { kind: string; decision: 'approved' | 'rejected'; at: number; document: string | null; confirmedText: string; reason: string | null; by: string | null };
const DOCS: [string, string][] = [['id-card', 'ID card'], ['passport', 'Passport'], ['residence-permit', 'Residence permit'], ['driving-licence', 'Driving licence']];
type Ticks = { ticks: string[]; doc: string };
const allTicked = (v: Ticks) => !!v.doc && v.ticks.length === 4;

/** What the admin checks before approving: the four ticks and the document type (kept as the record of the check). */
function Checklist({ name, faceText, value, onChange }: { name: string; faceText: string; value: Ticks; onChange: (v: Ticks) => void }) {
  const items: [string, string][] = [
    ['genuine', 'The ID looks genuine and isn’t expired'],
    ['adult', 'They are 18 or older (date of birth on the ID)'],
    ['name', `The name matches the account${name ? `: ${name}` : ''}`],
    ['face', faceText],
  ];
  const flip = (k: string) => onChange({ ...value, ticks: value.ticks.includes(k) ? value.ticks.filter((x) => x !== k) : [...value.ticks, k] });
  return (
    <div className="row" style={{ alignItems: 'flex-start', gap: 18, borderTop: '1px solid var(--hair)', paddingTop: 12 }}>
      <fieldset style={{ border: 0, margin: 0, padding: 0, flex: '2 1 360px', minWidth: 0, display: 'grid', gap: 8 }}>
        <legend className="small" style={{ fontWeight: 700, padding: 0, marginBottom: 8 }}>Tick what you checked</legend>
        {items.map(([k, l]) => (
          <label key={k} className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer', fontSize: 14 }}>
            <input type="checkbox" checked={value.ticks.includes(k)} onChange={() => flip(k)} style={{ width: 18, height: 18, accentColor: '#111111', flex: 'none' }} />{l}
          </label>
        ))}
      </fieldset>
      <label className="small" style={{ flex: '1 1 200px', display: 'grid', gap: 6, fontWeight: 700 }}>Document
        <select value={value.doc} onChange={(e) => onChange({ ...value, doc: e.target.value })} style={{ border: '2px solid var(--ink)', borderRadius: 12, padding: '8px 10px', background: 'var(--white)', font: 'inherit', fontWeight: 700 }}>
          <option value="">Choose…</option>
          {DOCS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
    </div>
  );
}

/** One line about a decided check: who, when, which document and what they confirmed. */
function CheckLine({ check }: { check: CheckRecord | null }) {
  if (!check) return <div className="small muted">Decided before ZeitMit kept a record of each check.</div>;
  return (
    <div className="small">
      {check.decision === 'approved' ? 'Approved' : 'Rejected'} by <b>{check.by ?? 'an admin (account deleted)'}</b> · {when(check.at)}
      {check.document ? ` · ${check.document}` : ''}{check.confirmedText ? ` · ${check.confirmedText}` : ''}
    </div>
  );
}

function IdChecks({ say, refresh, openPerson }: Ctx & { openPerson: (id: string) => void }) {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [list, setList] = useState<IdCheck[] | null>(null);
  const load = useCallback(() => { setList(null); api<IdCheck[]>('GET', `/admin/verifications?status=${status}`).then(setList).catch((e) => say(e.message)); }, [status, say]);
  useEffect(load, [load]);
  return (
    <>
      <h1>ID checks</h1>
      <p className="muted">Customers verify once before their first booking. Approved companions were checked when they applied.</p>
      <div className="tabs">
        {(['pending', 'approved', 'rejected'] as const).map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s === 'pending' ? 'Waiting' : s[0].toUpperCase() + s.slice(1)}</button>)}
      </div>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">Nothing here.</p> : (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
          {list.map((u) => status === 'pending'
            ? <IdCheckCard key={u.id} u={u} say={say} openPerson={openPerson} onDone={() => { load(); refresh(); }} />
            : (
              <div key={u.id} className="card" style={{ display: 'grid', gap: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2 style={{ fontSize: 20, overflowWrap: 'anywhere', minWidth: 0 }}><PersonLink id={u.id} name={u.name || u.email} open={openPerson} /></h2>
                  <span className="muted small" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{u.email}{u.submittedAt ? ` · sent ${when(u.submittedAt)}` : ''}</span>
                </div>
                <CheckLine check={u.check} />
                {u.note && u.status === 'rejected' ? <div className="small muted">They were told: {u.note}</div> : null}
              </div>
            ))}
        </div>
      )}
    </>
  );
}

/** A waiting check: the ID photo and selfie, their profile beside them, the four ticks and the document type. */
function IdCheckCard({ u, say, onDone, openPerson }: { u: IdCheck; say: (m: string) => void; onDone: () => void; openPerson: (id: string) => void }) {
  const [v, setV] = useState<Ticks>({ ticks: [], doc: '' });
  const [busy, setBusy] = useState(false);
  const decide = async (d: 'approve' | 'reject') => {
    let reason: string | undefined;
    if (d === 'reject') {
      const r = prompt(`Why can’t ${u.email} be verified? They’ll see this message.`, 'The photos weren’t clear enough to verify you.');
      if (r === null) return;
      reason = r;
    }
    setBusy(true);
    try {
      await api('POST', `/admin/verifications/${u.id}/${d}`, { reason, docType: v.doc || undefined, confirmed: v.ticks });
      say(d === 'reject' ? `${u.email} rejected. Photos deleted.` : u.selfieKind === 'face' ? `${u.email} can book now. ID photo deleted, selfie kept as their verified photo.` : `${u.email} can book now. Photos deleted.`);
      onDone();
    } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  };
  const fact = (k: string, val: ReactNode) => <div className="kv"><span className="muted">{k}</span><b style={{ textAlign: 'right' }}>{val}</b></div>;
  return (
    <div className="card" style={{ display: 'grid', gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ fontSize: 22, overflowWrap: 'anywhere', minWidth: 0 }}><PersonLink id={u.id} name={u.name || '—'} open={openPerson} /></h2>
        <span className="muted small" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{u.email}{u.submittedAt ? ` · sent ${when(u.submittedAt)}` : ''}</span>
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        {([['ID document', u.idPhotoUrl, '1 1 260px'], [u.selfieKind === 'face' ? 'Selfie (becomes their verified photo)' : 'Selfie with ID', u.selfieUrl, '0 1 220px']] as const).map(([l, url, flex]) => (
          <div key={l} style={{ display: 'grid', gap: 4, flex, minWidth: 0 }}>
            <div className="small" style={{ fontWeight: 700 }}>{l}</div>
            {url ? <PhotoLink url={url} priv alt={l} className="idphoto" /> : <div className="err">Missing</div>}
          </div>
        ))}
        <div style={{ flex: '1 1 240px', minWidth: 0, background: 'var(--cream)', borderRadius: 14, padding: '12px 14px', display: 'grid', gap: 6, fontSize: 14 }}>
          <div className="small" style={{ fontWeight: 700 }}>Their profile, to compare</div>
          {fact('Name on the account', u.name || '—')}
          {fact('Age on their profile', u.age ?? 'Not given')}
          {fact('Gender', u.gender === 'w' ? 'Woman' : u.gender === 'm' ? 'Man' : u.gender === 'nb' ? 'Non-binary' : 'Not given')}
          {fact('Joined', when(u.createdAt))}
          {fact('Bookings', u.bookings || 'None yet')}
          <button className="link" style={{ justifySelf: 'start' }} onClick={() => openPerson(u.id)}>Open their person page →</button>
        </div>
      </div>
      <Checklist name={u.name} faceText={u.selfieKind === 'face' ? 'The face in the selfie matches the ID photo' : 'The face in the selfie matches the ID they hold'} value={v} onChange={setV} />
      <div className="row">
        <button className="btn green" disabled={busy || !u.idPhotoUrl || !u.selfieUrl || !allTicked(v)} onClick={() => void decide('approve')}>Approve</button>
        <button className="btn red" disabled={busy} onClick={() => void decide('reject')}>Reject</button>
        {!allTicked(v) ? <span className="small muted">Approve works once all four are ticked and the document is chosen.</span> : null}
      </div>
      <div className="small muted" style={{ background: 'var(--cream)', borderRadius: 10, padding: '8px 10px', lineHeight: 1.5 }}>
        {u.selfieKind === 'face'
          ? 'The selfie must show just their face, clearly: companions they book see it to know who’s coming. Approving deletes the ID photo and keeps the selfie as their verified photo; rejecting deletes both. ZeitMit keeps a record instead: who checked, when, the document type and what you ticked. Click a photo to enlarge it.'
          : 'Sent from an older app, so there’s no verified photo. Both photos are deleted when you decide; ZeitMit keeps a record: who checked, when, the document type and what you ticked. Click a photo to enlarge it.'}
      </div>
    </div>
  );
}

type Applicant = {
  id: string; name: string; email: string; ageValue: number | null; area: string; tagline: string; bio: string; rate: number;
  interests: string[]; langs: [string, string][]; acts: string[]; ok: string[]; okVideo?: string[]; photoUrl: string | null; idPhotoUrl: string | null; status: string;
  g: 'w' | 'm' | 'nb'; pron?: string; gallery?: string[]; check: CheckRecord | null;
};

/** A companion application's ID check: the selfie holding their ID, the four ticks and the document type. */
function CompanionCheck({ a, decide }: { a: Applicant; decide: (a: Applicant, d: 'approve' | 'reject', v: Ticks) => Promise<void> }) {
  const [v, setV] = useState<Ticks>({ ticks: [], doc: '' });
  return (
    <>
      <div className="small" style={{ fontWeight: 700, marginTop: 6 }}>ID check: selfie holding ID</div>
      {a.idPhotoUrl ? <PhotoLink url={a.idPhotoUrl} priv alt="ID verification photo" className="idphoto" /> : <div className="err">No ID photo uploaded.</div>}
      <Checklist name={a.name} faceText="The face matches the ID they hold" value={v} onChange={setV} />
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn green" disabled={!a.idPhotoUrl || !allTicked(v)} onClick={() => void decide(a, 'approve', v)}>Approve</button>
        <button className="btn red" onClick={() => void decide(a, 'reject', v)}>Reject</button>
        {!allTicked(v) ? <span className="small muted">Approve works once all four are ticked and the document is chosen.</span> : null}
      </div>
      <div className="small muted">The photo is deleted when you decide. ZeitMit keeps a record: who checked, when, the document type and what you ticked.</div>
    </>
  );
}

function Companions({ say, refresh, openPerson }: Ctx & { openPerson: (id: string) => void }) {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [list, setList] = useState<Applicant[] | null>(null);
  const load = useCallback(() => { setList(null); api<Applicant[]>('GET', `/admin/companions?status=${status}`).then(setList).catch((e) => say(e.message)); }, [status, say]);
  useEffect(load, [load]);
  const decide = async (a: Applicant, d: 'approve' | 'reject', v: Ticks) => {
    if (d === 'reject' && !confirm(`Reject ${a.name}? Their ID photo will be deleted.`)) return;
    try {
      await api('POST', `/admin/companions/${a.id}/${d}`, { docType: v.doc || undefined, confirmed: v.ticks });
      say(d === 'approve' ? `${a.name} is live. ID photo deleted.` : `${a.name} rejected. ID photo deleted.`);
      load(); refresh();
    } catch (e) { say((e as Error).message); }
  };
  const remove = async (a: Applicant) => {
    if (!confirm(`Remove ${a.name}’s companion listing?\n\nTheir profile disappears from the app and open bookings are cancelled and refunded. Their account, earnings and payout history stay, so you can still pay what they earned. They can apply again.`)) return;
    try {
      const r = await api<{ refunded: number }>('DELETE', `/admin/companions/${a.id}`);
      say(`${a.name}’s listing removed${r.refunded ? `, ${r.refunded} booking(s) refunded` : ''}. Earnings stay.`);
    } catch (e) {
      say(/not found/i.test((e as Error).message) ? `${a.name}’s listing was already removed.` : (e as Error).message);
    }
    load(); refresh();
  };
  return (
    <>
      <h1>Companion reviews</h1>
      <div className="tabs">
        {(['pending', 'approved', 'rejected'] as const).map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
      </div>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">Nothing here.</p> : (
        <div className="grid">
          {list.map((a) => (
            <div key={a.id} className="card app-card">
              {a.photoUrl ? <img className="photo" src={photoSrc(a.photoUrl)} alt={`${a.name}’s listing photo`} /> : <div className="photo">No listing photo</div>}
              <div style={{ display: 'grid', gap: 8 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2 style={{ fontSize: 24 }}><PersonLink id={a.id} name={a.name} open={openPerson} />{a.ageValue ? `, ${a.ageValue}` : ''}</h2>
                  <span className="muted small">{a.email}</span>
                </div>
                <div className="small"><b>{eur(a.rate * 100)}/h</b> · {({ w: 'Woman', m: 'Man', nb: 'Non-binary' } as const)[a.g]}{a.pron ? ` (${a.pron})` : ''} · {a.area} · “{a.tagline}”</div>
                <div className="small" style={{ lineHeight: 1.55 }}>{a.bio}</div>
                <div>{a.acts.map((x) => <span key={x} className="pill">{x}</span>)}</div>
                <div className="small muted">Languages: {a.langs.map(([l, lv]) => `${l} (${lv})`).join(', ') || '—'} · Interests: {a.interests.join(', ') || '—'} · Boundaries: {a.ok.join(', ') || '—'}{a.acts.includes('call') ? ` · Video date boundaries: ${(a.okVideo ?? []).join(', ') || '—'}` : ''}</div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {(a.gallery ?? []).map((u) => <a key={u} href={photoSrc(u)} target="_blank" rel="noreferrer"><img className="thumb" src={photoSrc(u)} alt={`${a.name}’s photo`} /></a>)}
                  <span className="small muted">{(a.gallery ?? []).length} more photo{(a.gallery ?? []).length === 1 ? '' : 's'} · check they show the same person and nothing explicit</span>
                </div>
                {status === 'pending' ? <CompanionCheck a={a} decide={decide} /> : (
                  <>
                    <CheckLine check={a.check} />
                    <div className="row" style={{ marginTop: 6 }}>
                      <button className="btn red" onClick={() => void remove(a)}>Remove listing</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

type BookingRow = {
  id: string; status: string; kind: 'meet' | 'video'; pay_status: string; activity: string; starts_at: number; ends_at: number; created_at: number;
  expires_at: number; decided_at: number | null; conflict_with: string | null; total: number; customer: string; companion: string; companion_tz: string | null;
  customer_id: string; companion_id: string;
  cancel_note: string | null; cancelled_by: string | null; cancel_reason: string | null;
  /** ZeitMit's fee (kept once accepted), the companion's share (what they earned, once settled), what went back. */
  fee: number; subtotal: number; refunded: number;
  /** A video date: the minutes the companion was paid for, when less than booked. */
  billed_minutes: number | null;
  /** What ZeitMit paid the companion on top (a video date paid in part, then paid in full). */
  topup: number;
  /** In person: when each side said "I'm here", and how many reports name this booking ("not the same person"). */
  arr_customer: number | null; arr_companion: number | null; meet_reports: number;
};
/** What went back to the customer (bookings refunded before the fee rule have 0 recorded: they got everything back). */
const backOf = (b: BookingRow) => b.refunded || (b.pay_status === 'refunded' ? b.total : 0);
type Conflicts = {
  /** Confirmed bookings of one companion that overlap: there should never be any (accepting is one atomic statement). */
  overlaps: { a: string; b: string; companion: string; a_start: number; a_end: number; b_start: number; b_end: number; a_kind: string; b_kind: string }[];
  /** Requests that lost their time to another booking, with the one that won. */
  conflicted: { id: string; starts_at: number; ends_at: number; kind: string; decided_at: number | null; conflict_with: string | null; won_start: number | null; won_end: number | null; won_kind: string | null; won_status: string | null; companion: string; customer: string }[];
  /** Requests past their deadline the cron hasn't closed yet (it runs every 10 minutes). */
  stale: { id: string; starts_at: number; expires_at: number }[];
};
const STATUSES = ['pending', 'confirmed', 'completed', 'rejected', 'expired', 'conflicted', 'cancelled'] as const;
const STATUS_LABEL: Record<string, string> = { pending: 'Pending', confirmed: 'Confirmed', completed: 'Completed', rejected: 'Declined', expired: 'Expired', conflicted: 'Conflicted', cancelled: 'Cancelled' };
/** "Tue 10 Nov, 18:00–20:15" in Berlin (the companion's zone added when it's another). */
const span = (s: number, e: number, tz?: string | null) => {
  const zone = tz || 'Europe/Berlin';
  const d = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(s * 1000));
  const t = (u: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(u * 1000));
  return `${d}, ${t(s)}–${t(e)}${zone !== 'Europe/Berlin' ? ` (${zone})` : ''}`;
};

function Bookings({ say, refresh, openCall, openPerson }: Ctx & { openCall: (id: string) => void; openPerson: (id: string) => void }) {
  const [status, setStatus] = useState<string>('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<{ bookings: BookingRow[]; counts: Record<string, number> } | null>(null);
  const [conf, setConf] = useState<Conflicts | null>(null);
  const [meet, setMeet] = useState<string | null>(null);
  const load = useCallback(() => {
    const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) }).toString();
    api<{ bookings: BookingRow[]; counts: Record<string, number> }>('GET', `/admin/bookings${qs ? `?${qs}` : ''}`).then(setList).catch((e) => say(e.message));
    api<Conflicts>('GET', '/admin/bookings/conflicts').then(setConf).catch((e) => say(e.message));
  }, [say, status, q]);
  useEffect(load, [load]);
  const total = list ? Object.values(list.counts).reduce((n, x) => n + x, 0) : 0;
  const refund = async (b: BookingRow) => {
    const msg = b.pay_status === 'held'
      ? `Refund ${eur(b.total)} to ${b.customer} and cancel the booking?`
      : `${eur(b.total - backOf(b))} was already paid out for this booking. Refund it to ${b.customer} through Stripe anyway (e.g. a no-show or a complaint)?`;
    if (!confirm(msg)) return;
    try { await api('POST', `/admin/bookings/${b.id}/refund`); say('Refunded.'); } catch (e) { say((e as Error).message); }
    load(); refresh();
  };
  const cancel = async (b: BookingRow) => {
    if (!confirm(`Cancel this ${b.status === 'pending' ? 'request' : 'booking'} (${span(b.starts_at, b.ends_at, b.companion_tz)}) and refund ${eur(b.total)} to ${b.customer}? Both sides are told.`)) return;
    try { await api('POST', `/admin/bookings/${b.id}/cancel`); say('Cancelled and refunded.'); } catch (e) { say((e as Error).message); }
    load(); refresh();
  };
  return (
    <>
      <h1>Bookings & payments</h1>
      {conf ? (
        <div className="card" style={{ marginBottom: 16, display: 'grid', gap: 8 }}>
          <b>Conflict checks</b>
          <div className="small">
            {conf.overlaps.length
              ? <span className="status s-cancelled">{conf.overlaps.length} overlapping upcoming confirmed booking{conf.overlaps.length === 1 ? '' : 's'}</span>
              : <span className="status s-confirmed">No overlapping upcoming confirmed bookings</span>}
            {' '}
            {conf.stale.length
              ? <span className="status s-pending">{conf.stale.length} request{conf.stale.length === 1 ? '' : 's'} past the deadline, closed by the next cron run</span>
              : <span className="status s-confirmed">No requests past their deadline</span>}
          </div>
          {conf.overlaps.map((o) => (
            <div key={o.a + o.b} className="small"><b>{o.companion}</b>: {o.a} ({o.a_kind}, {span(o.a_start, o.a_end)}) overlaps {o.b} ({o.b_kind}, {span(o.b_start, o.b_end)})</div>
          ))}
          {conf.conflicted.length ? (
            <details>
              <summary className="small">Latest requests that lost their time ({conf.conflicted.length})</summary>
              <div className="scroll-x"><table style={{ marginTop: 8 }}>
                <thead><tr><th>Request</th><th>Customer</th><th>Companion</th><th>Wanted</th><th>Taken by</th><th>When</th></tr></thead>
                <tbody>{conf.conflicted.map((x) => (
                  <tr key={x.id}>
                    <td className="small">{x.id}</td><td>{x.customer}</td><td>{x.companion}</td><td>{x.kind} · {span(x.starts_at, x.ends_at)}</td>
                    <td className="small">{x.conflict_with ? `${x.conflict_with} (${x.won_kind} · ${x.won_start && x.won_end ? span(x.won_start, x.won_end) : '?'}, ${x.won_status})` : '—'}</td>
                    <td>{x.decided_at ? when(x.decided_at) : '—'}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            </details>
          ) : null}
        </div>
      ) : null}
      <div className="tabs" style={{ flexWrap: 'wrap' }}>
        <button className={!status ? 'on' : ''} onClick={() => setStatus('')}>All {total ? `(${total})` : ''}</button>
        {STATUSES.map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{STATUS_LABEL[s]} {list?.counts[s] ? `(${list.counts[s]})` : ''}</button>)}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Booking id, email or companion name" style={{ width: '100%', maxWidth: 420, marginBottom: 12, padding: '8px 12px', border: '2px solid var(--ink)', borderRadius: 12 }} />
      <div className="card" style={{ overflowX: 'auto' }}>
        {!list ? <p className="muted">Loading…</p> : !list.bookings.length ? <p className="muted">No bookings here.</p> : (
          <table>
            <thead><tr><th>When</th><th>Kind</th><th>Customer</th><th>Companion</th><th>Activity</th><th>Status</th><th>Payment</th><th>Total</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {list.bookings.map((b) => (
                <tr key={b.id}>
                  <td>{span(b.starts_at, b.ends_at, b.companion_tz)}<div className="small muted">booked {when(b.created_at)}</div></td>
                  <td>{b.kind === 'video' ? 'Video' : 'In person'}</td>
                  <td><PersonLink id={b.customer_id} name={b.customer} open={openPerson} /></td><td><PersonLink id={b.companion_id} name={b.companion} open={openPerson} /></td><td>{b.activity}</td>
                  <td><span className={`status s-${b.status}`}>{STATUS_LABEL[b.status] ?? b.status}</span>{b.status === 'pending' ? <div className="small muted">accept by {when(b.expires_at)}</div> : null}</td>
                  <td>{b.pay_status}</td>
                  <td>
                    {eur(b.total)}
                    {/* Settled: what came back, and what the companion earned (a video date paid in part: for how long). */}
                    {backOf(b) > 0 && backOf(b) < b.total ? <div className="small muted">{eur(backOf(b))} back · fee {eur(b.fee)} kept</div> : null}
                    {backOf(b) >= b.total && b.pay_status === 'refunded' ? <div className="small muted">all refunded</div> : null}
                    {b.pay_status === 'released' && backOf(b) < b.total ? <div className="small muted">companion {eur(b.subtotal)}{b.billed_minutes !== null ? ` for ${b.billed_minutes} min` : ''}{b.topup ? ` + ${eur(b.topup)} from ZeitMit` : ''}</div> : null}
                  </td>
                  <td className="small">
                    {b.cancelled_by ? <><b>by {b.cancelled_by}</b>{b.cancel_reason ? ` · ${b.cancel_reason}` : ''}</> : null}
                    {b.cancel_note ? <div className="muted">{b.cancel_note}</div> : null}
                    {b.conflict_with ? <div>time taken by {b.conflict_with}</div> : null}
                    {b.decided_at && b.status !== 'pending' ? <div className="muted">decided {when(b.decided_at)}</div> : null}
                    {b.arr_customer || b.arr_companion ? <div>I’m here: {[b.arr_customer ? `customer ${when(b.arr_customer)}` : '', b.arr_companion ? `companion ${when(b.arr_companion)}` : ''].filter(Boolean).join(', ')}</div> : null}
                    {b.meet_reports ? <div><b className="err">Reported: not the same person</b></div> : null}
                    {b.kind === 'meet' && b.status === 'confirmed' && b.pay_status === 'held' && b.ends_at < Date.now() / 1000 ? <div><b>Code never entered</b></div> : null}
                    {!b.cancelled_by && !b.cancel_note && !b.conflict_with && !b.decided_at && !b.arr_customer && !b.arr_companion ? <span className="muted">—</span> : null}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {b.kind === 'video' && ['confirmed', 'completed', 'cancelled'].includes(b.status) ? <><button className="btn" onClick={() => openCall(b.id)}>Call log</button>{' '}</> : null}
                    {b.kind === 'meet' && (b.arr_customer || b.arr_companion || b.meet_reports || (b.status === 'confirmed' && b.starts_at < Date.now() / 1000))
                      ? <><button className="btn" onClick={() => setMeet(meet === b.id ? null : b.id)}>{meet === b.id ? 'Hide meet-up' : 'Meet-up'}</button>{' '}</> : null}
                    {b.status === 'pending' || b.status === 'confirmed' ? <button className="btn" onClick={() => void cancel(b)}>Cancel</button> : null}
                    {' '}
                    {b.pay_status !== 'refunded' ? <button className={`btn ${b.pay_status === 'released' ? '' : 'red'}`} onClick={() => void refund(b)}>Refund</button> : null}
                  </td>
                </tr>
              )).flatMap((row, i) => {
                const b = list.bookings[i];
                return meet === b.id ? [row, <tr key={`${b.id}-meet`}><td colSpan={10}><MeetUp id={b.id} say={say} onChanged={() => { load(); refresh(); }} /></td></tr>] : [row];
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

type UserRow = { id: string; email: string; name: string; role: string; suspended: number; id_status: string; created_at: number };

function Users({ say, openPerson }: Ctx & { openPerson: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<UserRow[] | null>(null);
  const load = useCallback(() => { api<UserRow[]>('GET', `/admin/users?q=${encodeURIComponent(q)}`).then(setList).catch((e) => say(e.message)); }, [q, say]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const toggle = async (u: UserRow) => {
    const s = !u.suspended;
    if (s && !confirm(`Suspend ${u.email}?`)) return;
    try { await api('POST', `/admin/users/${u.id}/suspend`, { suspended: s }); say(s ? 'Suspended.' : 'Reactivated.'); load(); } catch (e) { say((e as Error).message); }
  };
  const remove = async (u: UserRow) => {
    const typed = prompt(`Delete ${u.email} permanently?\n\nThis removes the account and everything linked to it: profile, companion listing, bookings, chats, reviews and photos. Open bookings are cancelled and refunded. It can’t be undone.\n\nType DELETE to confirm.`);
    if (typed?.trim().toUpperCase() !== 'DELETE') return;
    const del = (force: boolean) => api<{ refunded: number }>('DELETE', `/admin/users/${u.id}${force ? '?force=1' : ''}`);
    try {
      let r: { refunded: number };
      try {
        r = await del(false);
      } catch (e) {
        // They're still owed money: deleting loses the record of it, so ask once more.
        if ((e as { code?: string }).code !== 'unpaid' || !confirm(`${(e as Error).message}\n\nPay or reject it under Payouts first. Delete anyway?`)) throw e;
        r = await del(true);
      }
      say(`${u.email} deleted${r.refunded ? `, ${r.refunded} booking(s) refunded` : ''}.`);
    } catch (e) {
      say(/not found/i.test((e as Error).message) ? `${u.email} was already deleted.` : (e as Error).message);
    }
    load();
  };
  return (
    <>
      <h1>Users</h1>
      <DeletionRequests say={say} refresh={() => {}} openPerson={openPerson} />
      <input className="search" placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
      <div className="card" style={{ overflowX: 'auto' }}>
        {!list ? <p className="muted">Loading…</p> : (
          <table>
            <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>ID</th><th>Joined</th><th /></tr></thead>
            <tbody>{list.map((u) => (
              <tr key={u.id} style={{ opacity: u.suspended ? 0.55 : 1 }}>
                <td><PersonLink id={u.id} name={u.email} open={openPerson} /></td><td>{u.name || '—'}</td><td>{u.role}</td><td>{u.id_status}</td><td>{when(u.created_at)}</td>
                <td>{u.role !== 'admin' ? (
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className={`btn ${u.suspended ? '' : 'red'}`} onClick={() => void toggle(u)}>{u.suspended ? 'Reactivate' : 'Suspend'}</button>
                    <button className="btn red" onClick={() => void remove(u)}>Delete</button>
                  </div>
                ) : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}

type ReviewRow = { id: string; author_name: string; activity: string; stars: number; text: string; created_at: number; companion: string };

function Reviews({ say }: Ctx) {
  const [list, setList] = useState<ReviewRow[] | null>(null);
  const load = useCallback(() => { api<ReviewRow[]>('GET', '/admin/reviews').then(setList).catch((e) => say(e.message)); }, [say]);
  useEffect(load, [load]);
  const remove = async (r: ReviewRow) => {
    if (!confirm(`Delete ${r.author_name}’s review of ${r.companion}? The companion’s rating is recalculated.`)) return;
    try { await api('DELETE', `/admin/reviews/${r.id}`); say('Review deleted.'); } catch (e) { say(/not found/i.test((e as Error).message) ? 'That review was already deleted.' : (e as Error).message); }
    load();
  };
  return (
    <>
      <h1>Reviews</h1>
      <p className="muted">The newest 200 reviews. Delete anything abusive, fake or off-platform.</p>
      <div className="card" style={{ overflowX: 'auto' }}>
        {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">No reviews yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Companion</th><th>From</th><th>Stars</th><th>Review</th><th /></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id}>
                <td>{when(r.created_at)}</td><td>{r.companion}</td><td>{r.author_name} · {r.activity}</td>
                <td>{'★'.repeat(r.stars)}</td><td style={{ maxWidth: 360 }}>{r.text || <span className="muted">No text</span>}</td>
                <td><button className="btn red" onClick={() => void remove(r)}>Delete</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}

type PayoutRow = {
  id: string; amount: number; status: 'requested' | 'paid' | 'rejected'; holderName: string; iban: string; reference: string | null; note: string | null;
  createdAt: number; decidedAt: number | null; email: string; name: string; accountName: string; shortBy: number;
  /** 'stripe': a transfer to their Stripe account, sent by approving it here; 'bank': a bank transfer you send by hand. */
  method?: 'bank' | 'stripe'; transferId?: string | null;
};

function Payouts({ say, refresh }: Ctx) {
  const [status, setStatus] = useState<'requested' | 'paid' | 'rejected'>('requested');
  const [list, setList] = useState<PayoutRow[] | null>(null);
  const load = useCallback(() => { setList(null); api<PayoutRow[]>('GET', `/admin/payouts?status=${status}`).then(setList).catch((e) => say(e.message)); }, [status, say]);
  useEffect(load, [load]);
  const copy = (text: string) => { navigator.clipboard.writeText(text).then(() => say('Copied.'), () => say(text)); };
  const paid = async (p: PayoutRow) => {
    if (p.method === 'stripe') {
      if (!confirm(`Send ${eur(p.amount)} to ${p.name}'s Stripe account now?\n\nStripe pays it out to their bank.`)) return;
      try { const r = await api<{ transferId?: string }>('POST', `/admin/payouts/${p.id}/paid`, {}); say(`Sent through Stripe (${r.transferId ?? 'transfer'}). ${p.name} has been notified.`); } catch (e) { say((e as Error).message); }
      load(); refresh();
      return;
    }
    const ref = prompt(`Mark ${eur(p.amount)} to ${p.holderName} as paid?\n\nSend the bank transfer first. Add the transfer reference (optional), then press OK.`, '');
    if (ref === null) return;
    try { await api('POST', `/admin/payouts/${p.id}/paid`, { reference: ref }); say(`Marked as paid. ${p.name} has been notified.`); } catch (e) { say((e as Error).message); }
    load(); refresh();
  };
  const reject = async (p: PayoutRow) => {
    const why = prompt(`Why can’t this payout be sent? ${p.name} will see your reason, and the ${eur(p.amount)} goes back to their balance.`, '');
    if (!why) return;
    try { await api('POST', `/admin/payouts/${p.id}/reject`, { reason: why }); say('Rejected. The amount is back in their balance.'); } catch (e) { say((e as Error).message); }
    load(); refresh();
  };
  return (
    <>
      <h1>Payouts</h1>
      <p className="muted">Companions request their available earnings here. Send a SEPA transfer from your business account, then mark it as paid.</p>
      <div className="tabs">
        {(['requested', 'paid', 'rejected'] as const).map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{{ requested: 'To send', paid: 'Paid', rejected: 'Rejected' }[s]}</button>)}
      </div>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">{status === 'requested' ? 'No payouts to send.' : 'Nothing here.'}</p> : (
        <div className="grid">
          {list.map((p) => (
            <div key={p.id} className="card" style={{ display: 'grid', gap: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 28 }}>{eur(p.amount)}</h2>
                <span className="muted small">{p.name} · {p.email} · requested {when(p.createdAt)}</span>
              </div>
              <div className="small" style={{ display: 'grid', gap: 6 }}>
                {p.method === 'stripe' ? <div><b>Through Stripe:</b> approving it sends the money to their Stripe account at once; Stripe checks who they are and pays their bank.</div> : null}
                {p.method !== 'stripe' ? <><div>Account holder: <b>{p.holderName}</b>{p.accountName && p.accountName.toLowerCase() !== p.holderName.toLowerCase() ? <span className="err"> · ZeitMit name: {p.accountName}. Check it matches their ID.</span> : null}</div>
                <div className="row" style={{ gap: 10 }}>
                  <span style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 15 }}>{p.iban}</span>
                  <button className="btn" onClick={() => copy(p.iban.replace(/\s/g, ''))}>Copy IBAN</button>
                  <button className="btn" onClick={() => copy((p.amount / 100).toFixed(2))}>Copy amount</button>
                </div></> : null}
                {p.shortBy > 0 ? <div className="err">A refund since this request means they’re now {eur(p.shortBy)} short. Reject it and let them request again.</div> : null}
                {p.status === 'paid' ? <div className="muted">Paid {p.decidedAt ? when(p.decidedAt) : ''}{p.reference ? ` · reference: ${p.reference}` : ''}</div> : null}
                {p.status === 'rejected' ? <div className="muted">Rejected {p.decidedAt ? when(p.decidedAt) : ''} · {p.note}</div> : null}
              </div>
              {p.status === 'requested' ? (
                <div className="row">
                  <button className="btn green" onClick={() => void paid(p)}>{p.method === 'stripe' ? 'Send through Stripe' : 'Mark as paid'}</button>
                  <button className="btn red" onClick={() => void reject(p)}>Reject</button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
