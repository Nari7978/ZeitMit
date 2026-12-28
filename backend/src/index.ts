import { Hono } from 'hono';
import { support, ticketsAdmin } from './routes/tickets';
import { backfillTickets, ticketHeldPayments } from './lib/tickets';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv, Env } from './types';
import { requireAdmin, requireAuth } from './lib/auth';
import { auth } from './routes/auth';
import { me } from './routes/me';
import { companions } from './routes/companions';
import { askFeedback, bookings, cleanArrivals, companionBookings, endVideoDates, expirePending, expireReschedules, expireUnpaid, remindMeetups } from './routes/bookings';
import { companionProfile } from './routes/companionProfile';
import { endOldCheckins, escalateMissedCheckins, gifts, liveCheckin, safety } from './routes/safety';
import { livePage, notFoundPage, pickLang } from './livePage';
import { admin } from './routes/admin';
import { admin2fa } from './routes/admin2fa';
import { cleanRateLimits } from './lib/ratelimit';
import { applyRetention, encryptLegacyIbans, escalateDeletions } from './lib/retention';
import { cleanOrphanPhotos, movePhotosToR2 } from './lib/photoStore';
import { clientErrors } from './routes/clientErrors';
import { chat } from './chat';
import { calls } from './calls';
import { photos } from './routes/photos';
import { payouts } from './routes/payouts';
import { live } from './routes/live';
import { stripeOn } from './lib/stripe';
import { cleanSiteMessages, site, siteAdmin } from './routes/site';
import { cleanJobs, jobsAdmin, jobsPublic } from './routes/jobs';

export { ChatRoom } from './chat';
export { CallRoom } from './calls';

const app = new Hono<AppEnv>();

/**
 * Browsers may call the API only from ZeitMit's own sites: the admin panel, the website (contact form, waitlist), their
 * preview builds, local development and any extra origins in ALLOWED_ORIGINS. The phone app sends no Origin, so CORS
 * doesn't apply to it.
 */
const SITES = ['https://zeitmit-admin.pages.dev', 'https://zeitmit.pages.dev'];
const allowedOrigin = (origin: string, env: Env) => {
  if (!origin) return null;
  const extra = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (SITES.includes(origin) || extra.includes(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.(zeitmit-admin|zeitmit)\.pages\.dev$/.test(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
};
app.use('*', cors({
  origin: (origin, c) => allowedOrigin(origin, c.env as Env),
  allowHeaders: ['Authorization', 'Content-Type', 'X-ZeitMit-Api'],
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
}));

app.get('/', (c) => c.json({ name: 'zeitmit-api', ok: true, devLoginCodes: c.env.DEV_LOGIN_CODES === 'true', payments: stripeOn(c.env), email: !!(c.env.BREVO_API_KEY || c.env.RESEND_API_KEY) }));

app.route('/auth', auth);
app.route('/companions', companions);
app.route('/photos', photos);
// Error reports from the app (no login needed: an error can happen before it)
app.route('/client-errors', clientErrors);
// The website's contact form and waitlist (no login)
app.route('/site/jobs', jobsPublic);
app.route('/site', site);

/** Stripe Checkout lands here, then hands control back to the app via its URL scheme. */
app.get('/payments/return', (c) => {
  const q = new URLSearchParams({ kind: c.req.query('kind') ?? '', id: c.req.query('id') ?? '', status: c.req.query('status') ?? '' });
  const deep = `zeitmit://payment-done?${q}`;
  const ok = c.req.query('status') === 'success';
  return c.html(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZeitMit</title>
<body style="font-family:system-ui;background:#FFE94D;color:#111;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">
<div><h1 style="font-size:28px">${ok ? 'Payment done' : 'Payment cancelled'}</h1><p>Returning to ZeitMit…</p>
<p><a href="${deep}" style="color:#111;font-weight:700">Tap here if nothing happens</a></p></div>
<script>location.href=${JSON.stringify(deep)}</script></body>`);
});

/** Stripe's payout onboarding sends companions back here; the page hands over to the app's Payouts screen. */
const backToPayouts = (title: string, text: string) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZeitMit</title>
<body style="font-family:system-ui;background:#FFE94D;color:#111;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">
<div><h1 style="font-size:28px">${title}</h1><p>${text}</p>
<p><a href="zeitmit://payouts" style="color:#111;font-weight:700">Back to ZeitMit</a></p></div>
<script>location.href="zeitmit://payouts"</script></body>`;
app.get('/payouts/stripe-return', (c) => c.html(backToPayouts('Thanks!', 'Returning to ZeitMit…')));
app.get('/payouts/stripe-refresh', (c) => c.html(backToPayouts('This link has expired', 'Open the app and tap “Get paid with Stripe” again.')));

/** Live safety page for a trusted contact (private link from WhatsApp, no login). */
app.get('/t/:token', async (c) => {
  const lang = pickLang(c.req.header('Accept-Language'));
  const live = await liveCheckin(c.env, c.req.param('token'));
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Robots-Tag', 'noindex');
  if (!live) return c.html(notFoundPage(lang), 404);
  return c.html(livePage(live, lang, c.env.SITE_URL));
});

app.use('/me/*', requireAuth);
app.use('/me', requireAuth);
app.route('/me', me);

app.use('/bookings/*', requireAuth);
app.use('/bookings', requireAuth);
app.route('/bookings', bookings);

app.use('/companion/*', requireAuth);
app.use('/companion', requireAuth);
app.route('/companion/bookings', companionBookings);
app.route('/companion/payouts', payouts);
app.route('/companion', companionProfile);

app.use('/conversations/*', requireAuth);
app.use('/conversations', requireAuth);
app.route('/conversations', chat);

app.use('/calls/*', requireAuth);
app.route('/calls', calls);

app.use('/safety/*', requireAuth);
app.route('/safety', safety);

app.use('/live/*', requireAuth);
app.use('/live', requireAuth);
app.route('/live', live);

app.use('/gifts/*', requireAuth);
app.use('/gifts', requireAuth);
app.route('/gifts', gifts);

app.use('/support/*', requireAuth);
app.use('/support', requireAuth);
app.route('/support', support);

app.use('/admin/*', requireAuth, requireAdmin);
app.route('/admin/2fa', admin2fa);
app.route('/admin/site', siteAdmin);
app.route('/admin/jobs', jobsAdmin);
app.route('/admin/tickets', ticketsAdmin);
app.route('/admin', admin);

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message, ...(typeof err.cause === 'string' ? { code: err.cause } : {}) }, err.status);
  if (err instanceof SyntaxError) return c.json({ error: 'Invalid JSON body.' }, 400);
  console.error(err);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found.' }, 404));

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(Promise.all([expirePending(env), expireUnpaid(env), expireReschedules(env), askFeedback(env), escalateMissedCheckins(env), endOldCheckins(env), endVideoDates(env), remindMeetups(env)]));
    // Once an hour (the cron runs every 2 minutes): website messages past their time, "I'm here" selfies past their week
    if (new Date(event.scheduledTime).getUTCMinutes() < 2) {
      ctx.waitUntil(Promise.all([cleanSiteMessages(env), cleanJobs(env), cleanArrivals(env), ticketHeldPayments(env), backfillTickets(env), cleanRateLimits(env),
        applyRetention(env), escalateDeletions(env), encryptLegacyIbans(env), movePhotosToR2(env), cleanOrphanPhotos(env)]));
    }
  },
} satisfies ExportedHandler<Env>;
