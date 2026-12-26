import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireAuth, verifySession } from '../lib/auth';
import { fail, newId } from '../lib/util';
import { propose, waitingOf } from '../lib/profileChanges';
import { signatureOk } from '../lib/photoLinks';
import { photoBody, storePhoto } from '../lib/photoStore';

const MAX_B64 = 700_000; // ≈ 500 KB image; the app sends ~100 KB JPEGs
const KINDS = ['avatar', 'companion', 'gallery', 'id', 'face', 'arrival'] as const;
/** Never public: the ID check's photos, the verified face photo and "I'm here" selfies. */
const PRIVATE = new Set(['id', 'face', 'arrival']);

export const photos = new Hono<AppEnv>();

/**
 * Upload a photo. Body: { kind: 'avatar' | 'companion' | 'gallery' | 'id' | 'face' | 'arrival', data: base64, mime? }
 * avatar → becomes the user's picture; companion → the companion listing photo (if a listing exists; on an approved
 * listing it waits for review first: `review: true`);
 * gallery → one of a companion's extra photos (attached with the application or PUT /companion/gallery);
 * id → the ID document (or, from older apps, a selfie holding it): kept private for the admin review and deleted after
 * the decision; face → the ID check's selfie of just the face: private, kept as the verified photo once approved;
 * arrival → an "I'm here" selfie at a meet-up: private (owner and admins), deleted after a week.
 */
photos.post('/', requireAuth, async (c) => {
  const u = c.get('user');
  const { kind, data, mime } = await c.req.json<{ kind: (typeof KINDS)[number]; data: string; mime?: string }>();
  if (!KINDS.includes(kind)) fail(400, 'Unknown photo type.');
  if (!data || typeof data !== 'string' || data.length > MAX_B64) fail(400, 'That photo is too large. Try another one.');
  if (!/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) fail(400, 'Invalid image data.');
  const type = mime === 'image/png' ? 'image/png' : 'image/jpeg';
  const id = newId('ph');
  // The file goes to R2 when the bucket is bound, otherwise into the database as before (lib/photoStore.ts).
  const stored = await storePhoto(c.env, id, type, data);
  await c.env.DB.prepare('INSERT INTO photos (id, owner_id, kind, mime, data, storage) VALUES (?, ?, ?, ?, ?, ?)').bind(id, u.id, kind, type, stored.data, stored.storage).run();

  if (kind === 'avatar') {
    const old = await c.env.DB.prepare('SELECT avatar_id FROM users WHERE id = ?').bind(u.id).first<{ avatar_id: string | null }>();
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE users SET avatar_id = ? WHERE id = ?').bind(id, u.id),
      c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ?').bind(old?.avatar_id ?? '', u.id),
    ]);
  } else if (kind === 'companion') {
    const old = await c.env.DB.prepare('SELECT photo_id, status FROM companions WHERE user_id = ?').bind(u.id).first<{ photo_id: string | null; status: string }>();
    if (old?.status === 'approved') {
      // An approved listing's new photo waits for review (admin → Profile changes); the current one stays until then.
      await c.env.DB.batch(propose(c.env, u.id, 'photo', id, old.photo_id, (await waitingOf(c.env, u.id)).get('photo')));
      return c.json({ id, url: `/photos/${id}`, review: true }, 201);
    }
    if (old) {
      await c.env.DB.batch([
        c.env.DB.prepare('UPDATE companions SET photo_id = ? WHERE user_id = ?').bind(id, u.id),
        c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ?').bind(old.photo_id ?? '', u.id),
      ]);
    }
  }
  return c.json({ id, url: `/photos/${id}` }, 201);
});

/**
 * Serve a photo. Profile photos are public. Private ones only to their owner and admins, and a verified face photo
 * also through a signed link that runs out (given to companions the customer booked: lib/photoLinks.ts).
 */
photos.get('/:id', async (c) => {
  const id = c.req.param('id');
  const p = await c.env.DB.prepare('SELECT owner_id, kind, mime, data, storage FROM photos WHERE id = ?').bind(id)
    .first<{ owner_id: string; kind: string; mime: string; data: string; storage: string }>();
  if (!p) fail(404, 'Photo not found.');
  const priv = PRIVATE.has(p!.kind);
  if (priv && !(p!.kind === 'face' && (await signatureOk(c.env, id, c.req.query('exp'), c.req.query('sig'))))) {
    const h = c.req.header('Authorization') ?? '';
    // The token comes in the header only (the admin panel fetches private photos with it), never in the URL.
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    const viewer = token ? await verifySession(token, c.env.JWT_SECRET) : null;
    if (!viewer || (viewer.role !== 'admin' && viewer.id !== p!.owner_id)) fail(403, 'Not allowed.');
  }
  const body = await photoBody(c.env, id, p!);
  if (!body) fail(404, 'Photo not found.');
  return new Response(body, {
    headers: {
      'Content-Type': p!.mime,
      // A verified photo may be cached on the phone for a day (its signed link changes daily); other private ones never.
      'Cache-Control': p!.kind === 'face' ? 'private, max-age=86400' : priv ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
});
