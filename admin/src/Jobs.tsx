// Admin → Jobs: job postings for the website's Careers page (draft → on the website → closed), and the applications
// sent from there. Open jobs show on the website at once, each on its own page (its link to share); open applications
// ("No fitting role?") come without a job. Each application is also emailed to the team addresses.
// Applications are deleted 6 months after a decision (declined or hired), and at the latest 12 months after they came in.
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { api, when } from './api';
import type { Ctx } from './shared';

type JobStatus = 'draft' | 'open' | 'closed';
type Job = {
  id: string; titleDe: string; titleEn: string; kind: string; kindLabel: string; place: string; textDe: string; textEn: string;
  status: JobStatus; createdAt: number; updatedAt: number; openedAt: number | null; closedAt: number | null; applications: number; newApplications: number;
  links: Links | null;
};
type Links = { de: string; en: string };
type OpenApplication = { links: Links | null; applications: number; newApplications: number };
type Data = { jobs: Job[]; kinds: Kind[]; openApplication: OpenApplication };
type AppStatus = 'new' | 'reviewing' | 'declined' | 'hired';
type Application = {
  id: string; jobId: string; jobTitle: string; name: string; email: string; link: string | null; message: string; lang: string;
  status: AppStatus; createdAt: number; decidedAt: number | null;
};
type Kind = { id: string; label: string };
type Show = 'open' | 'declined' | 'hired' | 'all';

const JOB_STATUS: Record<JobStatus, [string, string]> = { draft: ['Draft', 'var(--butter)'], open: ['On the website', 'var(--mint-soft)'], closed: ['Closed', 'var(--cream)'] };
const APP_STATUS: Record<AppStatus, [string, string]> = {
  new: ['New', 'var(--blush)'], reviewing: ['In review', 'var(--lilac)'], declined: ['Declined', 'var(--cream)'], hired: ['Hired', 'var(--mint-soft)'],
};
const field: CSSProperties = { border: '2px solid var(--ink)', borderRadius: 12, padding: '8px 10px', background: 'var(--white)', width: '100%', font: 'inherit' };
const label: CSSProperties = { display: 'grid', gap: 4, fontWeight: 700 };
const titleOf = (j: Pick<Job, 'titleEn' | 'titleDe'>) => j.titleEn || j.titleDe;
const small: CSSProperties = { padding: '4px 10px' };
const count = (n: number, fresh: number) => `${n} application${n === 1 ? '' : 's'}${fresh ? ` · ${fresh} new` : ''}`;

export function Jobs({ say, refresh }: Ctx) {
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState<Job | 'new' | null>(null);
  const [apps, setApps] = useState<Application[] | null>(null);
  const [show, setShow] = useState<Show>('open');
  const [jobFilter, setJobFilter] = useState('');

  const loadJobs = useCallback(() => {
    api<Data>('GET', '/admin/jobs').then(setData).catch((e) => say(e.message));
  }, [say]);
  const loadApps = useCallback(() => {
    api<Application[]>('GET', `/admin/jobs/applications?show=${show}${jobFilter ? `&job=${encodeURIComponent(jobFilter)}` : ''}`).then(setApps).catch((e) => say(e.message));
  }, [show, jobFilter, say]);
  useEffect(() => { loadJobs(); }, [loadJobs]);
  useEffect(() => { setApps(null); loadApps(); }, [loadApps]);
  const reload = () => { loadJobs(); loadApps(); refresh(); };

  const setJobStatus = async (j: Job, status: JobStatus) => {
    try {
      await api('PATCH', `/admin/jobs/${j.id}`, { status });
      say(status === 'open' ? 'It’s on the website now.' : status === 'closed' ? 'Closed: it’s off the website.' : 'Back to draft: it’s off the website.');
      reload();
    } catch (e) { say((e as Error).message); }
  };
  const removeJob = async (j: Job) => {
    const extra = j.applications ? ` and its ${j.applications} application${j.applications === 1 ? '' : 's'}` : '';
    if (!confirm(`Delete “${titleOf(j)}”${extra} for good?`)) return;
    try { await api('DELETE', `/admin/jobs/${j.id}`); say('Deleted.'); if (jobFilter === j.id) setJobFilter(''); reload(); } catch (e) { say((e as Error).message); }
  };
  const setAppStatus = async (a: Application, status: AppStatus) => {
    try { await api('PATCH', `/admin/jobs/applications/${a.id}`, { status }); reload(); } catch (e) { say((e as Error).message); }
  };
  const removeApp = async (a: Application) => {
    if (!confirm(`Delete the application from ${a.name} for good?`)) return;
    try { await api('DELETE', `/admin/jobs/applications/${a.id}`); say('Deleted.'); reload(); } catch (e) { say((e as Error).message); }
  };
  const tab = (v: Show, text: string) => <button className={show === v ? 'on' : ''} onClick={() => setShow(v)}>{text}</button>;
  const copyLink = (url: string) => {
    const byHand = () => { window.prompt('Copy this link:', url); };
    if (!navigator.clipboard) { byHand(); return; }
    navigator.clipboard.writeText(url).then(() => say('Link copied. Paste it anywhere: LinkedIn, WhatsApp, an email…'), byHand);
  };
  const linkButtons = (links: Links) => (
    <>
      <button className="btn" style={small} onClick={() => copyLink(links.de)}>Copy link (German)</button>
      <button className="btn" style={small} onClick={() => copyLink(links.en)}>Copy link (English)</button>
      <a className="btn" style={{ ...small, textDecoration: 'none' }} href={links.en} target="_blank" rel="noopener noreferrer">View</a>
    </>
  );
  const seeApps = (job: string) => { setJobFilter(job); setShow('all'); };

  return (
    <>
      <h1>Jobs</h1>
      <p className="muted" style={{ maxWidth: 700 }}>
        Jobs you put on the website show on its Careers page at once, in German and English, each on its own page with an Apply form: copy its
        link to share the job. Applications arrive here and are also emailed to the team addresses. They’re deleted 6 months after you decline
        or hire, and at the latest 12 months after they came in.
      </p>
      <div className="row" style={{ margin: '12px 0 16px' }}>
        <button className="btn dark" onClick={() => setEditing('new')}>New job</button>
      </div>
      {editing && data ? (
        <JobForm
          key={editing === 'new' ? 'new' : editing.id}
          job={editing === 'new' ? null : editing}
          kinds={data.kinds}
          say={say}
          onCancel={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); say(msg); reload(); }}
        />
      ) : null}

      {!data ? <p className="muted">Loading…</p> : !data.jobs.length ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>No jobs yet. The Careers page says there are no open roles right now.</p></div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {data.jobs.map((j) => {
            const [text, bg] = JOB_STATUS[j.status];
            const links = j.links;
            return (
              <div key={j.id} className="card" style={{ display: 'grid', gap: 8, opacity: j.status === 'closed' ? 0.7 : 1 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="pill" style={{ background: bg, margin: 0 }}>{text}</span>
                    <span className="small muted">{j.kindLabel}{j.place ? ` · ${j.place}` : ''}</span>
                  </div>
                  <span className="small muted">
                    {j.status === 'open' && j.openedAt ? `on the website since ${when(j.openedAt)}` : j.status === 'closed' && j.closedAt ? `closed ${when(j.closedAt)}` : `changed ${when(j.updatedAt)}`}
                  </span>
                </div>
                <div style={{ overflowWrap: 'anywhere' }}>
                  <b>{j.titleEn || <span className="muted">(no English title)</span>}</b>
                  <span className="small muted"> · {j.titleDe || '(kein deutscher Titel)'}</span>
                </div>
                <div className="small">
                  {j.applications ? (
                    <button className="btn" style={small} onClick={() => seeApps(j.id)}>{count(j.applications, j.newApplications)}</button>
                  ) : <span className="muted">No applications yet</span>}
                </div>
                {links ? <div className="row small" style={{ gap: 8 }}><span className="muted">Its page:</span>{linkButtons(links)}</div> : null}
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn" onClick={() => setEditing(j)}>Edit</button>
                  {j.status !== 'open' ? <button className="btn green" onClick={() => void setJobStatus(j, 'open')}>Put on the website</button> : null}
                  {j.status === 'open' ? <button className="btn" onClick={() => void setJobStatus(j, 'closed')}>Close</button> : null}
                  {j.status === 'closed' ? <button className="btn" onClick={() => void setJobStatus(j, 'draft')}>Back to draft</button> : null}
                  <button className="btn" onClick={() => void removeJob(j)}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {data ? (
        <div className="card" style={{ display: 'grid', gap: 8, marginTop: 14, background: 'var(--cream)' }}>
          <div><b>Open applications</b> <span className="small muted">· from people with no fitting job: the Careers page always offers this form</span></div>
          <div className="row small" style={{ gap: 8 }}>
            {data.openApplication.applications ? (
              <button className="btn" style={small} onClick={() => seeApps('open')}>{count(data.openApplication.applications, data.openApplication.newApplications)}</button>
            ) : <span className="muted">None yet</span>}
            {data.openApplication.links ? linkButtons(data.openApplication.links) : null}
          </div>
        </div>
      ) : null}

      <h2 style={{ marginTop: 32 }}>Applications</h2>
      <div className="row" style={{ marginBottom: 12, alignItems: 'flex-start' }}>
        <div className="tabs" style={{ flexWrap: 'wrap', margin: 0 }}>
          {tab('open', 'New and in review')}
          {tab('declined', 'Declined')}
          {tab('hired', 'Hired')}
          {tab('all', 'All')}
        </div>
        <select aria-label="Job" style={{ ...field, width: 'auto', maxWidth: 320 }} value={jobFilter} onChange={(e) => setJobFilter(e.target.value)}>
          <option value="">All jobs</option>
          <option value="open">Open applications</option>
          {(data?.jobs ?? []).map((j) => <option key={j.id} value={j.id}>{titleOf(j)}</option>)}
        </select>
      </div>
      {!apps ? <p className="muted">Loading…</p> : !apps.length ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>{show === 'open' ? 'No applications waiting.' : 'None here.'}</p></div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {apps.map((a) => {
            const [text, bg] = APP_STATUS[a.status];
            const subject = a.jobId === 'open'
              ? (a.lang === 'de' ? 'Deine Initiativbewerbung bei ZeitMit' : 'Your open application to ZeitMit')
              : (a.lang === 'de' ? `Deine Bewerbung: ${a.jobTitle}` : `Your application: ${a.jobTitle}`);
            return (
              <div key={a.id} className="card" style={{ display: 'grid', gap: 8, opacity: a.status === 'declined' ? 0.7 : 1 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="pill" style={{ background: bg, margin: 0 }}>{text}</span>
                    <span className="small muted">{a.jobTitle}</span>
                  </div>
                  <span className="small muted">{when(a.createdAt)}</span>
                </div>
                <div style={{ overflowWrap: 'anywhere' }}><b>{a.name}</b> <span className="small muted">({a.email}, {a.lang.toUpperCase()})</span></div>
                {a.link ? (
                  <div className="small" style={{ overflowWrap: 'anywhere' }}>
                    Link: <a href={a.link} target="_blank" rel="noopener noreferrer">{a.link}</a>
                  </div>
                ) : null}
                <blockquote style={{ margin: 0, padding: '10px 12px', background: 'var(--cream)', borderRadius: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{a.message}</blockquote>
                <div className="row" style={{ gap: 8 }}>
                  <a className="btn dark" style={{ textDecoration: 'none' }} href={`mailto:${a.email}?subject=${encodeURIComponent(subject)}`}>Reply by email</a>
                  {a.status === 'new' ? <button className="btn" onClick={() => void setAppStatus(a, 'reviewing')}>In review</button> : null}
                  {a.status !== 'hired' ? <button className="btn green" onClick={() => void setAppStatus(a, 'hired')}>Hired</button> : null}
                  {a.status !== 'declined' ? <button className="btn" onClick={() => void setAppStatus(a, 'declined')}>Decline</button> : null}
                  {a.status === 'declined' || a.status === 'hired' ? <button className="btn" onClick={() => void setAppStatus(a, 'reviewing')}>Back to review</button> : null}
                  <button className="btn" onClick={() => void removeApp(a)}>Delete</button>
                </div>
                {a.decidedAt ? <span className="small muted">Decided {when(a.decidedAt)}; deleted automatically 6 months later.</span> : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function JobForm({ job, kinds, say, onCancel, onSaved }: {
  job: Job | null; kinds: Kind[]; say: (m: string) => void; onCancel: () => void; onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState({
    titleEn: job?.titleEn ?? '', titleDe: job?.titleDe ?? '', kind: job?.kind ?? kinds[0]?.id ?? 'full_time', place: job?.place ?? '',
    textEn: job?.textEn ?? '', textDe: job?.textDe ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async (status?: JobStatus) => {
    if (!f.titleEn.trim() && !f.titleDe.trim()) { say('Give the job a title (German or English).'); return; }
    if (!f.textEn.trim() && !f.textDe.trim()) { say('Describe the job (German or English).'); return; }
    setBusy(true);
    try {
      if (job) {
        await api('PATCH', `/admin/jobs/${job.id}`, f);
        onSaved(job.status === 'open' ? 'Saved: the website shows the change.' : 'Saved.');
      } else {
        await api('POST', '/admin/jobs', { ...f, status: status ?? 'draft' });
        onSaved(status === 'open' ? 'It’s on the website now.' : 'Saved as a draft. It isn’t on the website yet.');
      }
    } catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void save(job ? undefined : 'draft'); };

  return (
    <form className="card" style={{ display: 'grid', gap: 12, marginBottom: 18 }} onSubmit={submit}>
      <h3 style={{ margin: 0 }}>{job ? 'Edit job' : 'New job'}</h3>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="small" style={{ ...label, flex: '1 1 260px' }}>Title (English)<input style={field} value={f.titleEn} onChange={set('titleEn')} placeholder="Community & Safety Lead" maxLength={120} /></label>
        <label className="small" style={{ ...label, flex: '1 1 260px' }}>Title (German)<input style={field} value={f.titleDe} onChange={set('titleDe')} placeholder="Community- & Safety-Lead" maxLength={120} /></label>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <label className="small" style={{ ...label, flex: '1 1 200px' }}>Kind
          <select style={field} value={f.kind} onChange={set('kind')}>{kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </label>
        <label className="small" style={{ ...label, flex: '1 1 260px' }}>Where (optional)<input style={field} value={f.place} onChange={set('place')} placeholder="Berlin · hybrid" maxLength={80} /></label>
      </div>
      <label className="small" style={label}>Description (English)
        <textarea className="note" style={{ minHeight: 140 }} value={f.textEn} onChange={set('textEn')} placeholder={'What the job is, what you’d do, what you bring.\n- Start a line with “- ” for a bullet point'} />
      </label>
      <label className="small" style={label}>Description (German)
        <textarea className="note" style={{ minHeight: 140 }} value={f.textDe} onChange={set('textDe')} placeholder={'Worum es geht, was du machst, was du mitbringst.\n- Mit „- “ am Zeilenanfang wird ein Aufzählungspunkt daraus'} />
      </label>
      <p className="small muted" style={{ margin: 0 }}>Plain text: an empty line starts a new paragraph, “- ” starts a bullet point, and a short line just above bullet points becomes their heading. If one language is empty, the website shows the other one.</p>
      <div className="row" style={{ gap: 8 }}>
        {job ? (
          <button className="btn dark" type="submit" disabled={busy}>Save changes</button>
        ) : (
          <>
            <button className="btn dark" type="button" disabled={busy} onClick={() => void save('open')}>Save and put on the website</button>
            <button className="btn" type="submit" disabled={busy}>Save as draft</button>
          </>
        )}
        <button className="btn" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
