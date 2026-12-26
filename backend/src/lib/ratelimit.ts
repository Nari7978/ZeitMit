import type { Context } from 'hono';
import type { AppEnv, Env } from '../types';
import { now, sha256 } from './util';

const HOUR = 3600;

/**
 * The caller's network for rate limits, as a hash (never the IP itself). Null for local development: behind Cloudflare
 * every request has CF-Connecting-IP (set by Cloudflare, not by the caller); without it, or from this machine, it's a
 * local test run, which logs in many accounts from one address.
 */
export async function clientKey(c: Context<AppEnv>): Promise<string | null> {
  const ip = c.req.header('CF-Connecting-IP');
  if (!ip || ip === '127.0.0.1' || ip === '::1') return null;
  return (await sha256(`${ip}|${c.env.JWT_SECRET}`)).slice(0, 32);
}

const windowStart = (sec = HOUR) => Math.floor(now() / sec) * sec;

/** Counts one hit for `key` in this hour. True when that passes `limit` (the hit still counts). */
export async function hit(env: Env, key: string, limit: number): Promise<boolean> {
  const r = await env.DB.prepare(
    'INSERT INTO rate_limits (key, win, n) VALUES (?, ?, 1) ON CONFLICT (key, win) DO UPDATE SET n = n + 1 RETURNING n',
  ).bind(key, windowStart()).first<{ n: number }>();
  return (r?.n ?? 0) > limit;
}

/** Hits counted for `key` in this hour, without adding one. */
export async function hits(env: Env, key: string): Promise<number> {
  const r = await env.DB.prepare('SELECT n FROM rate_limits WHERE key = ? AND win = ?').bind(key, windowStart()).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Hourly clean-up: counters older than a day. */
export async function cleanRateLimits(env: Env) {
  await env.DB.prepare('DELETE FROM rate_limits WHERE win < ?').bind(now() - 86400).run();
}
