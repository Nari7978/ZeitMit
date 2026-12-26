import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { verifySession } from '../lib/auth';
import { clientKey, hit } from '../lib/ratelimit';
import { newId } from '../lib/util';

/**
 * Error reports from the app (mobile/src/lib/errors.ts): the error, the screen, the app version and phone type, no
 * personal content. No login needed, since an error can happen before it. Kept 30 days (lib/retention.ts).
 */
export const clientErrors = new Hono<AppEnv>();

const PER_HOUR = 30;

clientErrors.post('/', async (c) => {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);
  const message = str(b.message, 500).trim();
  if (!message) return c.json({ error: 'Nothing to report.' }, 400);
  const h = c.req.header('Authorization') ?? '';
  let userId: string | null = null;
  if (h.startsWith('Bearer ')) {
    try {
      userId = (await verifySession(h.slice(7), c.env.JWT_SECRET))?.id ?? null;
    } catch {
      userId = null;
    }
  }
  // At most 30 reports an hour per person or network, so a crash loop can't fill the database.
  const net = await clientKey(c);
  const key = userId ? `err:user:${userId}` : net ? `err:net:${net}` : null;
  if (key && (await hit(c.env, key, PER_HOUR))) return c.json({ ok: true, dropped: true });
  await c.env.DB.prepare('INSERT INTO client_errors (id, user_id, message, stack, screen, fatal, app_version, platform) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId('ce'), userId, message, str(b.stack, 2000), str(b.screen, 120), b.fatal ? 1 : 0, str(b.appVersion, 20), str(b.platform, 40))
    .run();
  return c.json({ ok: true }, 201);
});
