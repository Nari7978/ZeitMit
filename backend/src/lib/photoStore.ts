// Where photo files live. With a PHOTOS bucket (Cloudflare R2) bound to the Worker, new photos go there and older ones
// move there in the background; the database keeps only who owns a photo and what kind it is. Without the bucket,
// photos stay in the database as base64 (as before), so nothing changes until R2 is switched on.
import type { Env } from '../types';
import { now } from './util';

const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));

/** Stores an upload; returns where it went ('r2' or 'd1') and what to keep in the database's data column. */
export async function storePhoto(env: Env, id: string, mime: string, b64: string): Promise<{ storage: 'r2' | 'd1'; data: string }> {
  if (!env.PHOTOS) return { storage: 'd1', data: b64 };
  await env.PHOTOS.put(id, bytesOf(b64), { httpMetadata: { contentType: mime } });
  return { storage: 'r2', data: '' };
}

/** The file of a photo row, or null if it's gone. */
export async function photoBody(env: Env, id: string, row: { storage: string; data: string }): Promise<ReadableStream | Uint8Array | null> {
  if (row.storage === 'r2') {
    const obj = await env.PHOTOS?.get(id);
    return obj ? obj.body : null;
  }
  return row.data ? bytesOf(row.data) : null;
}

/** Hourly: moves up to 25 photos from the database to R2 (only once the bucket is bound). */
export async function movePhotosToR2(env: Env) {
  if (!env.PHOTOS) return;
  const rows = await env.DB.prepare("SELECT id, mime, data FROM photos WHERE storage = 'd1' AND data <> '' LIMIT 25").all<{ id: string; mime: string; data: string }>();
  for (const r of rows.results) {
    await env.PHOTOS.put(r.id, bytesOf(r.data), { httpMetadata: { contentType: r.mime } });
    await env.DB.prepare("UPDATE photos SET storage = 'r2', data = '' WHERE id = ? AND storage = 'd1'").bind(r.id).run();
  }
}

/**
 * Hourly: files in R2 whose photo row is gone (deleted with an account, a gallery change or the "I'm here" clean-up)
 * are deleted too, 500 a run, walking the bucket page by page.
 */
export async function cleanOrphanPhotos(env: Env) {
  if (!env.PHOTOS) return;
  const state = await env.DB.prepare("SELECT value FROM app_state WHERE key = 'photo_sweep'").first<{ value: string }>();
  const listed = await env.PHOTOS.list({ limit: 500, ...(state?.value ? { cursor: state.value } : {}) });
  const keys = listed.objects.filter((o) => o.uploaded.getTime() / 1000 < now() - 3600).map((o) => o.key); // a fresh upload may not have its row yet
  if (keys.length) {
    const known = new Set<string>();
    for (let i = 0; i < keys.length; i += 90) {
      const part = keys.slice(i, i + 90);
      const r = await env.DB.prepare(`SELECT id FROM photos WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all<{ id: string }>();
      for (const x of r.results) known.add(x.id);
    }
    const gone = keys.filter((k) => !known.has(k));
    if (gone.length) await env.PHOTOS.delete(gone);
  }
  const next = listed.truncated ? listed.cursor : '';
  await env.DB.prepare("INSERT INTO app_state (key, value) VALUES ('photo_sweep', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(next).run();
}
