// Job postings against the local API: jobs written in the admin panel (draft → open → closed), the public list the
// website shows (in German or English), applications with their checks and hourly limit, the admin list of
// applications, and the hourly clean-up (6 months after a decision, 12 months at most).
// Needs DEV_LOGIN_CODES = "true" (local .dev.vars). Usage: node scripts/jobs.mjs [baseUrl]
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const run = Date.now().toString(36);
const who = (p) => `jobs-${p}-${run}@example.com`;
// Each run sends from its own made-up network, so the hourly limit of earlier runs doesn't count (203.0.113.0/24 is for docs).
const net = (n) => `203.0.113.${(parseInt(run.slice(-4), 36) + n) % 250 + 1}`;

const call = async (method, path, token, body, headers = {}) => {
  const res = await fetch(BASE + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --command "${q}"`, { stdio: 'pipe' });
const all = (q) => JSON.parse(execSync(`npx wrangler d1 execute DB --local --json --command "${q}"`, { stdio: 'pipe' }).toString())[0].results;
const login = async (email) => {
  const r = await call('POST', '/auth/request-code', null, { email });
  return (await call('POST', '/auth/verify', null, { email, code: r.data.devCode })).data;
};
const forge = (claims) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 1800, ...claims })}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const hourly = async () => {
  await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=*/2+*+*+*+*&time=${Math.floor(Date.now() / 3600000) * 3600000}`);
  await new Promise((r) => setTimeout(r, 2000));
};
const apply = (id, body, n = 0) => call('POST', `/site/jobs/${id}/apply`, null, body, { 'CF-Connecting-IP': net(n) });
const good = (p) => ({ name: 'Mira Test', email: who(p), link: 'https://example.com/mira', message: 'I would love to help people meet safely in Berlin.', consent: true, lang: 'en' });

const boss = await login(who('boss'));
sql(`UPDATE users SET role = 'admin' WHERE id = '${boss.user.id}'`);
const A = forge({ sub: boss.user.id, email: who('boss'), role: 'admin', scope: 'admin', mfa: true });
const customer = await login(who('customer'));

// ── Writing jobs ─────────────────────────────────────────────────────────────
let r = await call('POST', '/admin/jobs', A, { titleEn: '', titleDe: '', kind: 'full_time', textEn: 'x' });
ok(r.status === 400, `a job needs a title (${r.status})`);
r = await call('POST', '/admin/jobs', A, { titleEn: 'Test role', kind: 'astronaut', textEn: 'x' });
ok(r.status === 400, `and a known kind (${r.status})`);
r = await call('POST', '/admin/jobs', customer.token, { titleEn: 'Nope', kind: 'full_time', textEn: 'x' });
ok(r.status === 401 || r.status === 403, `only admins write jobs (${r.status})`);

const titleEn = `Community Lead ${run}`;
const titleDe = `Community-Lead ${run}`;
r = await call('POST', '/admin/jobs', A, {
  titleEn, titleDe, kind: 'part_time', place: 'Berlin · hybrid', textEn: 'You keep our community safe.\n- Answer members\n- Review reports', textDe: 'Du hältst unsere Community sicher.',
});
const job = r.data;
ok(r.status === 201 && job?.status === 'draft' && job.kindLabel === 'Part-time', `admin writes a job: a draft (${r.status}, ${job?.status})`);
let list = (await call('GET', '/site/jobs?lang=en')).data ?? [];
ok(!list.some((j) => j.id === job.id), 'a draft isn’t on the website');

r = await call('PATCH', `/admin/jobs/${job.id}`, A, { status: 'open' });
ok(r.status === 200 && r.data.status === 'open' && r.data.openedAt > 0, 'opened: it gets a date');
list = (await call('GET', '/site/jobs?lang=en')).data ?? [];
const en = list.find((j) => j.id === job.id);
ok(en?.title === titleEn && en.kind === 'part_time' && en.place === 'Berlin · hybrid' && en.text.includes('Review reports'), 'on the website in English');
const de = ((await call('GET', '/site/jobs?lang=de')).data ?? []).find((j) => j.id === job.id);
ok(de?.title === titleDe && de.text === 'Du hältst unsere Community sicher.', 'and in German');

r = await call('POST', '/admin/jobs', A, { titleDe: `Nur Deutsch ${run}`, kind: 'mini_job', textDe: 'Nur auf Deutsch beschrieben.', status: 'open' });
const deOnly = r.data;
const fallback = ((await call('GET', '/site/jobs?lang=en')).data ?? []).find((j) => j.id === deOnly.id);
ok(r.status === 201 && fallback?.title === `Nur Deutsch ${run}` && fallback.text === 'Nur auf Deutsch beschrieben.', 'a job written only in German shows in German on the English site');

r = await call('PATCH', `/admin/jobs/${job.id}`, A, { place: 'Berlin', textEn: 'You keep our community safe.' });
ok(r.status === 200 && r.data.place === 'Berlin' && r.data.status === 'open' && r.data.titleEn === titleEn, 'an edit changes only what was sent');

// ── Applying ─────────────────────────────────────────────────────────────────
r = await apply(job.id, { ...good('a'), name: '' });
ok(r.status === 400, `an application needs a name (${r.status})`);
r = await apply(job.id, { ...good('a'), email: 'not-an-email' });
ok(r.status === 400, `a valid email (${r.status})`);
r = await apply(job.id, { ...good('a'), link: 'javascript:alert(1)' });
ok(r.status === 400, `a link that starts with https:// (${r.status})`);
r = await apply(job.id, { ...good('a'), message: 'Hi' });
ok(r.status === 400, `a few lines about themselves (${r.status})`);
r = await apply(job.id, { ...good('a'), consent: false });
ok(r.status === 400, `and the privacy consent (${r.status})`);
r = await apply(job.id, { ...good('bot'), website: 'https://spam.example' });
ok(r.status === 200 && all(`SELECT COUNT(*) AS n FROM job_applications WHERE email = '${who('bot')}'`)[0].n === 0, 'a bot (the hidden field) gets “ok” and nothing is stored');

r = await apply(job.id, good('a'), 1);
ok(r.status === 200, `a good application goes in (${r.status})`);
r = await apply(job.id, good('a'), 1);
ok(r.status === 200 && all(`SELECT COUNT(*) AS n FROM job_applications WHERE email = '${who('a')}'`)[0].n === 1, 'sent twice the same day: one application');
const noLink = await apply(job.id, { ...good('b'), link: '' }, 2);
ok(noLink.status === 200, 'the link is optional');

// The hourly limit: 3 per sender.
r = await apply(job.id, good('c1'), 9);
const r2 = await apply(job.id, good('c2'), 9);
const r3 = await apply(job.id, good('c3'), 9);
const r4 = await apply(job.id, good('c4'), 9);
ok(r.status === 200 && r2.status === 200 && r3.status === 200 && r4.status === 429, `three an hour from one sender, then “try again” (${[r.status, r2.status, r3.status, r4.status]})`);

// ── The admin side ───────────────────────────────────────────────────────────
const jobs = (await call('GET', '/admin/jobs', A)).data;
const mine = jobs.jobs.find((j) => j.id === job.id);
ok(mine?.applications === 5 && mine.newApplications === 5, `the job counts its applications (${mine?.applications}, new ${mine?.newApplications})`);
ok(jobs.kinds.some((k) => k.id === 'working_student'), 'the kinds of job are listed for the form');
const stats = (await call('GET', '/admin/stats', A)).data;
ok(stats.newApplications >= 5, `the menu badge counts new applications (${stats.newApplications})`);
let apps = (await call('GET', `/admin/jobs/applications?job=${job.id}`, A)).data;
const a = apps.find((x) => x.email === who('a'));
ok(a && a.jobTitle === titleEn && a.link === 'https://example.com/mira' && a.status === 'new' && a.lang === 'en', 'the application with its job, link and language');
r = await call('GET', `/admin/jobs/applications?job=${job.id}`, customer.token);
ok(r.status === 401 || r.status === 403, `only admins see applications (${r.status})`);

r = await call('PATCH', `/admin/jobs/applications/${a.id}`, A, { status: 'reviewing' });
apps = (await call('GET', `/admin/jobs/applications?job=${job.id}`, A)).data;
ok(r.status === 200 && apps.find((x) => x.id === a.id)?.status === 'reviewing', 'marked “in review”: still in the open list');
r = await call('PATCH', `/admin/jobs/applications/${a.id}`, A, { status: 'declined' });
apps = (await call('GET', `/admin/jobs/applications?job=${job.id}`, A)).data;
const declined = (await call('GET', `/admin/jobs/applications?job=${job.id}&show=declined`, A)).data;
ok(r.status === 200 && !apps.some((x) => x.id === a.id) && declined.find((x) => x.id === a.id)?.decidedAt > 0, 'declined: out of the open list, with the date of the decision');
r = await call('PATCH', `/admin/jobs/applications/${a.id}`, A, { status: 'maybe' });
ok(r.status === 400, `an unknown status is refused (${r.status})`);

// ── Each job's own page (the link to share), open applications, co-founder roles ──
ok(mine?.links?.de?.endsWith(`/karriere/stelle/?id=${job.id}`) && mine.links.en.endsWith(`/en/careers/job/?id=${job.id}`), `an open job has its own link in both languages (${mine?.links?.en})`);
ok(jobs.openApplication?.links?.en?.endsWith('/en/careers/job/?id=open'), 'the open application form has a link too');
r = await apply('open', good('open'), 4);
ok(r.status === 200, `an open application, without a job (${r.status})`);
const openApps = (await call('GET', '/admin/jobs/applications?job=open', A)).data;
const oa = openApps.find((x) => x.email === who('open'));
ok(oa?.jobId === 'open' && oa.jobTitle === 'Open application', `listed as an open application (${oa?.jobTitle})`);
const counted = (await call('GET', '/admin/jobs', A)).data.openApplication;
ok(counted.applications >= 1 && counted.newApplications >= 1, `open applications are counted (${counted.applications}, new ${counted.newApplications})`);
r = await apply('open', { ...good('open2'), message: 'Hi' }, 4);
ok(r.status === 400, `an open application is checked like any other (${r.status})`);
r = await call('DELETE', `/admin/jobs/applications/${oa.id}`, A);
ok(r.status === 200, `an open application can be deleted (${r.status})`);
r = await call('POST', '/admin/jobs', A, { titleEn: `Co-Founder ${run}`, kind: 'co_founder', textEn: 'Build ZeitMit with me.' });
ok(r.status === 201 && r.data.kindLabel === 'Co-founder' && r.data.links === null, `a co-founder role; as a draft it has no link yet (${r.status}, ${r.data?.kindLabel})`);
if (r.data?.id) await call('DELETE', `/admin/jobs/${r.data.id}`, A);

// ── Closing ──────────────────────────────────────────────────────────────────
r = await call('PATCH', `/admin/jobs/${job.id}`, A, { status: 'closed' });
list = (await call('GET', '/site/jobs?lang=en')).data ?? [];
ok(r.status === 200 && r.data.closedAt > 0 && !list.some((j) => j.id === job.id), 'closed: off the website');
r = await apply(job.id, good('late'), 3);
ok(r.status === 404, `applying to a closed job: “not open any more” (${r.status})`);

// ── Retention ────────────────────────────────────────────────────────────────
const b = all(`SELECT id FROM job_applications WHERE email = '${who('b')}'`)[0].id;
sql(`UPDATE job_applications SET decided_at = unixepoch() - 183 * 86400 WHERE id = '${a.id}'`);
sql(`UPDATE job_applications SET created_at = unixepoch() - 366 * 86400 WHERE id = '${b}'`);
await hourly();
const left = all(`SELECT id FROM job_applications WHERE job_id = '${job.id}'`).map((x) => x.id);
ok(!left.includes(a.id), 'a declined application is deleted 6 months after the decision');
ok(!left.includes(b), 'any application is deleted 12 months after it came in');
ok(left.length === 3, `newer ones stay (${left.length})`);

// ── Deleting a job ───────────────────────────────────────────────────────────
r = await call('DELETE', `/admin/jobs/${job.id}`, A);
ok(r.status === 200 && all(`SELECT COUNT(*) AS n FROM job_applications WHERE job_id = '${job.id}'`)[0].n === 0, 'deleting a job deletes its applications');
await call('DELETE', `/admin/jobs/${deOnly.id}`, A);

console.log(failures ? `\n${failures} job check(s) failed` : '\nAll job checks passed');
process.exit(failures ? 1 : 0);
