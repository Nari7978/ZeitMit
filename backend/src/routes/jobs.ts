// Job postings: written in the admin panel (Jobs), shown on the website's Careers page, and the applications sent from
// there. No login on the website side.
//  * GET  /site/jobs?lang=de|en   open jobs in the visitor's language (the other language when one is empty)
//  * POST /site/jobs/:id/apply    name, email, an optional link (LinkedIn, portfolio, CV), a message, privacy consent.
//    A hidden field catches bots, each sender (hashed IP) has an hourly limit, and the team gets an email with Reply-To
//    set to the applicant. The id "open" is an open application ("No fitting role?"), sent without a job.
// Each job has its own page on the website (/karriere/stelle/?id=…, /en/careers/job/?id=…): its link to share.
// Admin (mounted under /admin/jobs, behind the admin check): jobs (draft → open → closed) and their applications.
// Applications are personal data: deleted 6 months after a decision (declined or hired) and at the latest 12 months
// after they came in (cleanJobs, from the hourly cron), as the privacy policy says.
import { Hono } from 'hono';
import type { AppEnv, Env } from '../types';
import { sendEmail } from '../lib/notify';
import { fail, newId, now } from '../lib/util';
import { EMAIL, langOf, oneLine, readBody, senderOf, teamEmails, text } from './site';

export const jobsPublic = new Hono<AppEnv>();
export const jobsAdmin = new Hono<AppEnv>();

export const JOB_KINDS = ['full_time', 'part_time', 'mini_job', 'working_student', 'internship', 'freelance', 'co_founder'] as const;
type Kind = (typeof JOB_KINDS)[number];
const KIND_LABEL: Record<Kind, string> = {
  full_time: 'Full-time', part_time: 'Part-time', mini_job: 'Mini-job', working_student: 'Working student', internship: 'Internship', freelance: 'Freelance',
  co_founder: 'Co-founder',
};
/** The job id of open applications, sent from the Careers page without a job. Real job ids start with "job_". */
export const OPEN_APPLICATION = 'open';
const JOB_STATUS = ['draft', 'open', 'closed'] as const;
const APP_STATUS = ['new', 'reviewing', 'declined', 'hired'] as const;
type AppStatus = (typeof APP_STATUS)[number];
/** Applications per sender and hour. */
const APPLY_PER_HOUR = 3;
/** How long applications are kept (seconds): after a decision, and at most. */
export const KEEP_APPLICATIONS = { decided: 182 * 86400, max: 365 * 86400 };

type JobRow = {
  id: string; title_de: string; title_en: string; kind: Kind; place: string; text_de: string; text_en: string;
  status: (typeof JOB_STATUS)[number]; created_at: number; updated_at: number; opened_at: number | null; closed_at: number | null;
};
type AppRow = {
  id: string; job_id: string; name: string; email: string; link: string | null; message: string; lang: string;
  status: AppStatus; created_at: number; decided_at: number | null;
};

/** The visitor's language, or the other one when a field is empty in theirs. */
const pick = (de: string, en: string, lang: 'de' | 'en') => (lang === 'de' ? de || en : en || de);
const titleOf = (j: Pick<JobRow, 'title_de' | 'title_en'>) => j.title_en || j.title_de;
/** A job's own page on the website, in both languages (the address to share). The open application form has one too. */
export const jobLinks = (env: Env, id: string) => (env.SITE_URL
  ? { de: `${env.SITE_URL}/karriere/stelle/?id=${encodeURIComponent(id)}`, en: `${env.SITE_URL}/en/careers/job/?id=${encodeURIComponent(id)}` }
  : null);

// ---------- Website ----------

jobsPublic.get('/', async (c) => {
  const lang = c.req.query('lang') === 'en' ? 'en' : 'de';
  const r = await c.env.DB.prepare(
    "SELECT id, title_de, title_en, kind, place, text_de, text_en, opened_at FROM jobs WHERE status = 'open' ORDER BY opened_at DESC, created_at DESC LIMIT 50",
  ).all<JobRow>();
  // Fresh every time: a job closed in the admin panel disappears from the website at once.
  c.header('Cache-Control', 'no-store');
  return c.json(r.results.map((j) => ({
    id: j.id, title: pick(j.title_de, j.title_en, lang), kind: j.kind, place: j.place, text: pick(j.text_de, j.text_en, lang), openedAt: j.opened_at,
  })));
});

jobsPublic.post('/:id/apply', async (c) => {
  const b = await readBody(c);
  if (text(b.website, 200)) return c.json({ ok: true }); // the hidden field: a bot
  const open = c.req.param('id') === OPEN_APPLICATION;
  const job = open ? null
    : await c.env.DB.prepare('SELECT id, title_de, title_en, status FROM jobs WHERE id = ?').bind(c.req.param('id')).first<JobRow>();
  if (!open && (!job || job.status !== 'open')) fail(404, 'This job isn’t open any more.');
  const jobId = open ? OPEN_APPLICATION : job!.id;
  const name = oneLine(text(b.name, 100));
  const email = text(b.email, 200).toLowerCase();
  const link = text(b.link, 500);
  const message = text(b.message, 5000);
  const lang = langOf(b.lang);
  if (!name) fail(400, 'Please enter your name.');
  if (!EMAIL.test(email)) fail(400, 'Please enter a valid email address.');
  if (link && !/^https?:\/\/\S+\.\S+$/i.test(link)) fail(400, 'Please enter a link that starts with https://');
  if (message.length < 20) fail(400, 'Please write a few lines about yourself.');
  const agreed = b.consent === true || (typeof b.consent === 'string' && ['on', 'true', 'yes', '1'].includes(b.consent.toLowerCase()));
  if (!agreed) fail(400, 'Please agree to the privacy notice.');
  const ipHash = await senderOf(c);
  const recent = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM job_applications WHERE ip_hash = ? AND created_at > ?')
    .bind(ipHash, now() - 3600).first<{ n: number }>();
  if ((recent?.n ?? 0) >= APPLY_PER_HOUR) fail(429, 'Too many applications. Please try again in an hour.');
  // Sent twice (a double click, or again the same day): one application.
  const twice = await c.env.DB.prepare('SELECT id FROM job_applications WHERE job_id = ? AND email = ? AND created_at > ?')
    .bind(jobId, email, now() - 86400).first<{ id: string }>();
  if (twice) return c.json({ ok: true });

  await c.env.DB.prepare('INSERT INTO job_applications (id, job_id, name, email, link, message, lang, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId('app'), jobId, name, email, link || null, message, lang, ipHash).run();
  const subject = open ? `Open application: ${name}` : `Application · ${titleOf(job!)}: ${name}`;
  const body = `${name} <${email}> ${open ? 'sent an open application' : `applied for “${titleOf(job!)}”`} on the website (language: ${lang.toUpperCase()}).\n\n`
    + `${link ? `Link: ${link}\n\n` : ''}${message}\n\n— Reply to this email to answer ${name}. The application is under Jobs in the admin panel.`;
  c.executionCtx.waitUntil(Promise.all(teamEmails(c.env).map((to) => sendEmail(c.env, to, subject, body, { replyTo: email }).catch(() => false))).catch(() => undefined));
  return c.json({ ok: true });
});

// ---------- Admin panel ----------

/** The editable fields of a job, checked. `partial`: only the fields sent (an edit). */
function jobFields(b: Record<string, unknown>, partial: boolean) {
  const out: Partial<Record<'title_de' | 'title_en' | 'kind' | 'place' | 'text_de' | 'text_en', string>> = {};
  const has = (k: string) => !partial || k in b;
  if (has('titleDe')) out.title_de = oneLine(text(b.titleDe, 120));
  if (has('titleEn')) out.title_en = oneLine(text(b.titleEn, 120));
  if (has('kind')) {
    if (!JOB_KINDS.includes(b.kind as Kind)) fail(400, 'Choose what kind of job it is.');
    out.kind = b.kind as Kind;
  }
  if (has('place')) out.place = oneLine(text(b.place, 80));
  if (has('textDe')) out.text_de = text(b.textDe, 8000);
  if (has('textEn')) out.text_en = text(b.textEn, 8000);
  return out;
}

const forAdmin = (env: Env, j: JobRow & { apps?: number; new_apps?: number }) => ({
  id: j.id, titleDe: j.title_de, titleEn: j.title_en, kind: j.kind, kindLabel: KIND_LABEL[j.kind] ?? j.kind, place: j.place,
  textDe: j.text_de, textEn: j.text_en, status: j.status, createdAt: j.created_at, updatedAt: j.updated_at, openedAt: j.opened_at, closedAt: j.closed_at,
  applications: j.apps ?? 0, newApplications: j.new_apps ?? 0,
  // Only an open job's page shows it; a draft's or a closed job's says it isn't open.
  links: j.status === 'open' ? jobLinks(env, j.id) : null,
});

jobsAdmin.get('/', async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT j.*, (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS apps,
       (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id AND a.status = 'new') AS new_apps
     FROM jobs j ORDER BY CASE j.status WHEN 'open' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, j.updated_at DESC LIMIT 200`,
  ).all<JobRow & { apps: number; new_apps: number }>();
  const openApps = await c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(status = 'new'), 0) AS fresh FROM job_applications WHERE job_id = ?")
    .bind(OPEN_APPLICATION).first<{ n: number; fresh: number }>();
  return c.json({
    jobs: r.results.map((j) => forAdmin(c.env, j)),
    kinds: JOB_KINDS.map((k) => ({ id: k, label: KIND_LABEL[k] })),
    openApplication: { links: jobLinks(c.env, OPEN_APPLICATION), applications: openApps?.n ?? 0, newApplications: openApps?.fresh ?? 0 },
  });
});

jobsAdmin.post('/', async (c) => {
  const b = await readBody(c);
  const f = jobFields(b, false);
  if (!f.title_de && !f.title_en) fail(400, 'Give the job a title (German or English).');
  if (!f.text_de && !f.text_en) fail(400, 'Describe the job (German or English).');
  const open = b.status === 'open';
  const id = newId('job');
  await c.env.DB.prepare(
    'INSERT INTO jobs (id, title_de, title_en, kind, place, text_de, text_en, status, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, f.title_de, f.title_en, f.kind, f.place, f.text_de, f.text_en, open ? 'open' : 'draft', open ? now() : null).run();
  const row = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  return c.json(forAdmin(c.env, row!), 201);
});

jobsAdmin.patch('/:id', async (c) => {
  const b = await readBody(c);
  const job = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(c.req.param('id')).first<JobRow>();
  if (!job) fail(404, 'Job not found.');
  const f = jobFields(b, true);
  const next = { ...job!, ...f };
  if (!next.title_de && !next.title_en) fail(400, 'Give the job a title (German or English).');
  if (!next.text_de && !next.text_en) fail(400, 'Describe the job (German or English).');
  let status = job!.status;
  if ('status' in b) {
    if (!JOB_STATUS.includes(b.status as JobRow['status'])) fail(400, 'Unknown status.');
    status = b.status as JobRow['status'];
  }
  const t = now();
  await c.env.DB.prepare(
    `UPDATE jobs SET title_de = ?, title_en = ?, kind = ?, place = ?, text_de = ?, text_en = ?, status = ?, updated_at = ?,
       opened_at = CASE WHEN ? = 'open' AND status <> 'open' THEN ? ELSE opened_at END,
       closed_at = CASE WHEN ? = 'closed' AND status <> 'closed' THEN ? WHEN ? = 'open' THEN NULL ELSE closed_at END
     WHERE id = ?`,
  ).bind(next.title_de, next.title_en, next.kind, next.place, next.text_de, next.text_en, status, t, status, t, status, t, status, job!.id).run();
  const row = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(job!.id).first<JobRow>();
  return c.json(forAdmin(c.env, row!));
});

/** Deletes a job and its applications for good. */
jobsAdmin.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(id).run();
  if (!res.meta.changes) fail(404, 'Job not found.');
  await c.env.DB.prepare('DELETE FROM job_applications WHERE job_id = ?').bind(id).run();
  return c.json({ ok: true });
});

jobsAdmin.get('/applications', async (c) => {
  const job = c.req.query('job');
  const show = c.req.query('show') ?? 'open';
  const where = [show === 'open' ? "a.status IN ('new', 'reviewing')" : APP_STATUS.includes(show as AppStatus) ? 'a.status = ?' : '1 = 1'];
  const binds: unknown[] = APP_STATUS.includes(show as AppStatus) ? [show] : [];
  if (job) { where.push('a.job_id = ?'); binds.push(job); }
  const r = await c.env.DB.prepare(
    `SELECT a.*, j.title_de, j.title_en FROM job_applications a LEFT JOIN jobs j ON j.id = a.job_id
     WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC LIMIT 300`,
  ).bind(...binds).all<AppRow & { title_de: string | null; title_en: string | null }>();
  return c.json(r.results.map((a) => ({
    id: a.id, jobId: a.job_id, jobTitle: a.job_id === OPEN_APPLICATION ? 'Open application' : a.title_en || a.title_de || '(deleted job)',
    name: a.name, email: a.email, link: a.link,
    message: a.message, lang: a.lang, status: a.status, createdAt: a.created_at, decidedAt: a.decided_at,
  })));
});

jobsAdmin.patch('/applications/:id', async (c) => {
  const b = await readBody(c);
  if (!APP_STATUS.includes(b.status as AppStatus)) fail(400, 'Unknown status.');
  const decided = b.status === 'declined' || b.status === 'hired';
  const res = await c.env.DB.prepare('UPDATE job_applications SET status = ?, decided_at = ? WHERE id = ?')
    .bind(b.status, decided ? now() : null, c.req.param('id')).run();
  if (!res.meta.changes) fail(404, 'Application not found.');
  return c.json({ ok: true });
});

jobsAdmin.delete('/applications/:id', async (c) => {
  const res = await c.env.DB.prepare('DELETE FROM job_applications WHERE id = ?').bind(c.req.param('id')).run();
  if (!res.meta.changes) fail(404, 'Application not found.');
  return c.json({ ok: true });
});

/** From the hourly cron: forgets sender hashes after a day, and deletes applications past their time. */
export async function cleanJobs(env: Env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE job_applications SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?').bind(t - 86400),
    env.DB.prepare("DELETE FROM job_applications WHERE status IN ('declined', 'hired') AND decided_at < ?").bind(t - KEEP_APPLICATIONS.decided),
    env.DB.prepare('DELETE FROM job_applications WHERE created_at < ?').bind(t - KEEP_APPLICATIONS.max),
  ]);
}
