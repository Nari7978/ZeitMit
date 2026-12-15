// Links to private photos that someone else may see for a while: a customer's verified photo, shown to companions
// they booked. The link carries a signature that runs out, so it can't be passed around for long, and the app can
// show it with a plain image (no login header needed).
import type { Env } from '../types';
import { now, safeEqual } from './util';

const enc = new TextEncoder();
let cached: { secret: string; key: CryptoKey } | null = null;

async function sign(secret: string, msg: string) {
  if (cached?.secret !== secret) {
    cached = { secret, key: await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) };
  }
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', cached.key, enc.encode(msg)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 32);
}

/** A link to a private photo that works until the end of tomorrow (UTC). It's the same all day, so the app can cache it. */
export async function signedPhotoUrl(env: Env, id: string) {
  const exp = (Math.floor(now() / 86400) + 2) * 86400;
  return `/photos/${id}?exp=${exp}&sig=${await sign(env.JWT_SECRET, `photo:${id}:${exp}`)}`;
}

/** Whether a signed link to this photo is genuine and hasn't run out. */
export async function signatureOk(env: Env, id: string, exp: string | undefined, sig: string | undefined) {
  const e = Number(exp);
  if (!sig || !Number.isInteger(e) || e < now()) return false;
  return safeEqual(sig, await sign(env.JWT_SECRET, `photo:${id}:${e}`));
}

/** Signed links for several photos at once (ids that are null are left out). */
export async function signedPhotos(env: Env, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  return new Map(await Promise.all(unique.map(async (id) => [id, await signedPhotoUrl(env, id)] as const)));
}
