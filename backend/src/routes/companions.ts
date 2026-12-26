import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { NEVER_OFFERED, VIDEO_NEVER_OFFERED } from '../types';
import { toCompanion, type CompanionRow } from '../lib/companions';
import { availabilityOf, freeNowAll, legacyViews, nextFreeAll } from '../lib/hours';
import { fail } from '../lib/util';

export const companions = new Hono<AppEnv>();

/**
 * Approved companions. Filtering and sorting happen client-side for this catalogue size. Each comes with when they're
 * next free (`next`, unix), whether that's today, and the weekdays with a free start, counting bookings and blocks:
 * for each kind they offer in `free` (in person, video), and for either at the top level. `freeNow`: free for a video
 * date right now (until when, and the longest that fits), or null.
 */
companions.get('/', async (c) => {
  const limit = Math.min(500, Math.max(1, Math.floor(Number(c.req.query('limit') ?? 500)) || 500));
  // The list is the same for everyone, so Cloudflare's edge cache keeps it for 30 seconds: a busy evening doesn't
  // recompute every companion's free times for each app that opens. Profiles, availability and booking always check
  // live times. (The Cache API works on a custom domain; on workers.dev and in local tests it's skipped.)
  const ip = c.req.header('CF-Connecting-IP');
  const cache = ip && ip !== '127.0.0.1' && ip !== '::1' ? (caches as unknown as { default?: Cache }).default : undefined;
  const key = new Request(`${new URL(c.req.url).origin}/companions?limit=${limit}&v=1`);
  const hit = cache ? await cache.match(key).catch(() => undefined) : undefined;
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  const [r, freeOf, freeNow] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM companions WHERE status = 'approved' ORDER BY rating IS NULL, rating DESC, review_count DESC LIMIT ?").bind(limit).all<CompanionRow>(),
    nextFreeAll(c.env),
    freeNowAll(c.env),
  ]);
  const body = JSON.stringify(r.results.map((row) => ({ ...toCompanion(row), ...freeOf(row.user_id), freeNow: freeNow.get(row.user_id) ?? null })));
  if (cache) c.executionCtx.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' } })).catch(() => {}));
  c.header('Cache-Control', 'no-store'); // phones always ask again: free times change with every booking
  c.header('Content-Type', 'application/json');
  return c.body(body);
});

companions.get('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare("SELECT * FROM companions WHERE user_id = ? AND status = 'approved'").bind(id).first<CompanionRow>();
  if (!row) fail(404, 'This companion isn’t available.');
  const [reviews, a] = await Promise.all([
    c.env.DB.prepare('SELECT author_name AS n, activity AS a, stars, text AS t, created_at FROM reviews WHERE companion_id = ? ORDER BY created_at DESC LIMIT 20').bind(id).all(),
    availabilityOf(c.env, id),
  ]);
  c.header('Cache-Control', 'no-store'); // free times change with every booking
  const old = a ? legacyViews(a) : { slots: [], meet: null, video: null };
  return c.json({
    ...toCompanion(row!), no: NEVER_OFFERED, noVideo: VIDEO_NEVER_OFFERED, reviewList: reviews.results, availability: a,
    // Older app versions: half-hour start times, one list and per kind.
    slots: old.slots, times: { meet: old.meet, video: old.video }, today: old.slots.length ? old.slots[0].times.length > 0 : false,
  });
});

/**
 * When a companion can be booked: their time zone, the earliest and latest start, the 15-minute step and, for each kind
 * of date they offer, the shortest and longest booking and the free intervals (unix). Everything else is unavailable.
 */
companions.get('/:id/availability', async (c) => {
  const a = await availabilityOf(c.env, c.req.param('id'));
  if (!a) fail(404, 'This companion isn’t available.');
  c.header('Cache-Control', 'no-store');
  return c.json(a);
});

/** Older app versions: half-hour start times per kind ({ meet, video }, null for a kind not offered). */
companions.get('/:id/times', async (c) => {
  const a = await availabilityOf(c.env, c.req.param('id'));
  c.header('Cache-Control', 'no-store');
  const v = a ? legacyViews(a) : { meet: null, video: null };
  return c.json({ meet: v.meet, video: v.video });
});

/** Older app versions: one list of half-hour start times. */
companions.get('/:id/slots', async (c) => {
  const a = await availabilityOf(c.env, c.req.param('id'));
  c.header('Cache-Control', 'no-store');
  return c.json(a ? legacyViews(a).slots : []);
});
