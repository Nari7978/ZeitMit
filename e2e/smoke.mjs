// Click-through test of the app (its web build) and the admin panel, with an accessibility scan.
//
// It signs in as a new customer, a demo companion and an admin, opens the main screens and checks each one:
//   - it shows what it should (a known text), not the crash screen
//   - no server error (5xx) and no uncaught error in the page
//   - no serious or critical accessibility problems (axe-core with the WCAG 2.2 A/AA rules)
//
// Needs the local API with test login codes and the demo companions, and both builds served:
//   API_URL   (default http://localhost:8787)  backend: wrangler dev, DEV_LOGIN_CODES=true, demo data loaded
//   APP_URL   (default http://localhost:8083)  mobile: `npx expo export -p web`, served by e2e/serve.mjs
//   ADMIN_URL (default http://localhost:8084)  admin: `npm run build`, served by e2e/serve.mjs
// e2e/run.sh sets all of this up; CI runs it (.github/workflows/checks.yml). Exits with 1 if any check fails.
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = (process.env.API_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const APP = (process.env.APP_URL ?? 'http://localhost:8083').replace(/\/$/, '');
const ADMIN = (process.env.ADMIN_URL ?? 'http://localhost:8084').replace(/\/$/, '');
const SECRET = process.env.JWT_SECRET ?? 'local-dev-secret-change-me';
const BACKEND = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'backend');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DEMO = ['Lena', 'Jonas', 'Amara', 'Yuki', 'Noah', 'Kai', 'Sofia', 'Mehmet'];

let failed = 0;
const axeFound = new Map(); // rule → { impact, help, nodes, screens }
const ok = (cond, label, detail = '') => {
  console.log(`${cond ? '✓' : '✗'} ${label}${!cond && detail ? `\n    ${detail}` : ''}`);
  if (!cond) failed++;
};

// ---------- API helpers ----------
const api = async (method, p, token, body) => {
  const r = await fetch(API + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async (email) => {
  const code = (await api('POST', '/auth/request-code', null, { email })).data?.devCode;
  if (!code) throw new Error(`No test login code for ${email}: is the API running with DEV_LOGIN_CODES=true?`);
  const r = await api('POST', '/auth/verify', null, { email, code });
  if (!r.data?.token) throw new Error(`Login failed for ${email} (${r.status})`);
  return r.data;
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** An admin-panel session like the real one after two-step login, for a user made admin in the local database. */
const adminToken = (userId) => {
  if (!/^[\w-]+$/.test(userId)) throw new Error(`Unexpected user id: ${userId}`);
  const persist = process.env.D1_PERSIST_TO ? ['--persist-to', process.env.D1_PERSIST_TO] : []; // a separate local database, if the API uses one
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', ...persist, '--command', `UPDATE users SET role = 'admin' WHERE id = '${userId}'`], { cwd: BACKEND, stdio: 'pipe' });
  const claims = { sub: userId, email: 'smoke-admin@example.com', role: 'admin', scope: 'admin', mfa: true, exp: Math.floor(Date.now() / 1000) + 1800 };
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}`;
  return `${head}.${crypto.createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};

// ---------- Browser helpers ----------
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});

async function session(storage, viewport) {
  // Reduced motion: the app then skips its fade-ins, so the contrast scan never catches a screen half faded in.
  const ctx = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
  await ctx.addInitScript((items) => {
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, storage);
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`uncaught error: ${String(e?.message ?? e).slice(0, 220)}`));
  page.on('response', (r) => {
    if (r.status() >= 500 && r.url().startsWith(API)) problems.push(`server error ${r.status()}: ${r.request().method()} ${r.url().slice(API.length)}`);
  });
  return { ctx, page, problems };
}

async function scan(s, name) {
  const res = await new AxeBuilder({ page: s.page }).withTags(AXE_TAGS).analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  for (const v of bad) {
    const seen = axeFound.get(v.id) ?? { impact: v.impact, help: v.help, nodes: 0, screens: new Set(), sample: v.nodes[0]?.target?.join(' ') };
    seen.nodes += v.nodes.length;
    seen.screens.add(name);
    axeFound.set(v.id, seen);
  }
  return bad;
}

/** Waits until one of the texts shows, then checks the screen: not crashed, no errors, accessibility scan. */
async function check(s, name, expect, { axe = true } = {}) {
  const texts = Array.isArray(expect) ? expect : [expect];
  try {
    await Promise.any(texts.map((t) => s.page.getByText(t).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 20000 })));
  } catch {
    const shown = (await s.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    ok(false, `${name}: shows “${texts[0]}”`, `the screen shows: ${shown || '(nothing)'}`);
    s.problems.length = 0;
    return;
  }
  await s.page.waitForTimeout(700); // late requests and images
  const crashed = await s.page.getByText('Something went wrong').count();
  const issues = [...(crashed ? ['the crash screen showed'] : []), ...s.problems];
  const bad = axe ? await scan(s, name) : [];
  ok(issues.length === 0 && bad.length === 0, name,
    [...issues, ...bad.map((v) => `accessibility (${v.impact}): ${v.help} [${v.id}] ×${v.nodes.length}`)].join('\n    '));
  s.problems.length = 0;
}

async function visit(s, base, route, name, expect, opts) {
  await s.page.goto(base + route, { waitUntil: 'domcontentloaded' });
  await check(s, name, expect, opts);
}

const appStorage = (token) => ({
  'zeitmit.session': token,
  'zeitmit.welcomed': '1',
  'zeitmit.pushAsked': '1',
  'zeitmit.reachAsked': String(Date.now()),
  'zeitmit.feedbackPopped': '[]',
});
const PHONE = { width: 412, height: 915 };

try {
  // ---------- 1) Customer ----------
  console.log('Customer (app, phone size)');
  const email = `smoke-${Date.now()}@example.com`;
  const cust = await login(email);
  await api('PATCH', '/me', cust.token, { name: 'Sam Smoke', ageConfirmed: true });
  const c = await session(appStorage(cust.token), PHONE);
  await visit(c, APP, '/', 'Discover', DEMO);
  await visit(c, APP, '/search', 'Search', 'Search');
  await visit(c, APP, '/bookings', 'Bookings', 'Bookings');
  await visit(c, APP, '/messages', 'Messages', 'Messages');
  await visit(c, APP, '/account', 'Account', 'Sam Smoke');
  await visit(c, APP, '/notifications', 'Notifications', 'Notifications');
  await visit(c, APP, '/settings', 'Settings', 'Settings');
  await visit(c, APP, '/support', 'Help & support', 'Help & support');
  // Click through: a companion's profile from Discover, then the booking flow.
  await c.page.goto(APP + '/', { waitUntil: 'domcontentloaded' });
  // A card that holds still (the row of faces at the top keeps moving): "Yuki, 30 …".
  const cards = c.page.getByRole('button', { name: /Yuki, \d+/ });
  try {
    await cards.first().waitFor({ state: 'attached', timeout: 20000 });
    let opened = false;
    for (let i = 0; i < (await cards.count()) && !opened; i++) {
      try {
        await cards.nth(i).click({ timeout: 5000 });
        await c.page.waitForURL(/\/profile\//, { timeout: 8000 });
        opened = true;
      } catch {
        // try the next card
      }
    }
    if (!opened) throw new Error('no card opened the profile');
    await check(c, 'Profile (tapped on Discover)', 'Yuki');
  } catch (e) {
    ok(false, 'Profile (tapped on Discover)', String(e.message ?? e).split('\n')[0]);
  }
  await visit(c, APP, '/book/demo_yuki', 'Booking flow', ['What would you like to do?', 'Pick a day and start time', 'Verify', 'ID check']);
  await c.ctx.close();

  // ---------- 2) Companion ----------
  console.log('Companion (app, phone size)');
  const yuki = await login('yuki@demo.zeitmit.app');
  const k = await session({ ...appStorage(yuki.token), 'zeitmit.mode': 'companion' }, PHONE);
  await visit(k, APP, '/companion', 'Companion overview', 'Companion mode');
  ok((await k.page.getByLabel(/Switch to customer mode/).count()) > 0, 'Companion header has the labelled mode switch');
  ok((await k.page.getByLabel(/Notifications/).count()) > 0, 'Companion header has the bell');
  await visit(k, APP, '/companion/requests', 'Requests', 'Requests');
  await visit(k, APP, '/companion/calendar', 'Calendar', 'Next 7 days');
  await visit(k, APP, '/companion/inbox', 'Companion messages', 'Messages');
  await visit(k, APP, '/companion/listing', 'Profile (your listing)', 'Your listing');
  // Settings and help live on the Profile tab.
  ok((await k.page.getByLabel('Settings').count()) > 0 && (await k.page.getByLabel('Help & support').count()) > 0, 'Profile has Settings and Help');
  await k.ctx.close();

  // ---------- 3) Admin panel ----------
  console.log('Admin panel (desktop size)');
  const boss = await login(`smoke-admin-${Date.now()}@example.com`);
  const a = await session({ 'zeitmit.admin.session': adminToken(boss.user?.id ?? boss.id) }, { width: 1280, height: 860 });
  await visit(a, ADMIN, '/', 'Admin: Overview', 'Last 7 days', { axe: false });
  for (const label of ['Live now', 'Tickets', 'SOS', 'ID checks', 'Companion reviews', 'Profile changes', 'Bookings & payments', 'Payouts', 'Reviews', 'Users', 'Website', 'Jobs', 'App errors']) {
    try {
      await a.page.getByRole('button', { name: new RegExp(`^${label.replace(/[&]/g, '\\$&')}`) }).first().click({ timeout: 10000 });
      await a.page.waitForTimeout(900);
      const crashed = await a.page.getByText('Something went wrong').count();
      ok(!crashed && a.problems.length === 0, `Admin: ${label}`, [...(crashed ? ['crashed'] : []), ...a.problems].join('\n    '));
    } catch (e) {
      ok(false, `Admin: ${label}`, String(e.message ?? e).split('\n')[0]);
    }
    a.problems.length = 0;
  }
  await a.ctx.close();
} catch (e) {
  ok(false, 'setup', String(e?.stack ?? e));
} finally {
  await browser.close();
}

if (axeFound.size) {
  console.log('\nAccessibility problems found (serious or critical):');
  for (const [id, v] of axeFound) console.log(`  ${v.impact.padEnd(8)} ${id}: ${v.help} — ${v.nodes} element(s) on ${[...v.screens].join(', ')}\n           e.g. ${v.sample}`);
}
console.log(failed ? `\n${failed} click-through check(s) failed` : '\nAll click-through checks passed');
process.exit(failed ? 1 : 0);
