import type { Env } from '../types';

/**
 * Encryption at rest for sensitive fields (bank details, admin two-step secrets): AES-256-GCM with a key derived from
 * the DATA_KEY Worker secret (created by the deploy workflow). Stored as "enc:v1:<iv>:<ciphertext>".
 * Values written before the key existed stay readable: anything without the prefix is returned as it is.
 */
const PREFIX = 'enc:v1:';
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));

const keys = new Map<string, Promise<CryptoKey>>();
function dataKey(env: Env): Promise<CryptoKey> | null {
  const secret = env.DATA_KEY;
  if (!secret || secret.length < 16) return null;
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.digest('SHA-256', enc.encode(secret)).then((raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
    keys.set(secret, k);
  }
  return k;
}

export const encryptionOn = (env: Env) => !!dataKey(env);
export const isEncrypted = (v: string | null | undefined) => !!v && v.startsWith(PREFIX);

/** Encrypts `plain`. Without DATA_KEY it is stored as it is (and encrypted later by encryptLegacy jobs). */
export async function seal(env: Env, plain: string): Promise<string> {
  const k = dataKey(env);
  if (!k) return plain;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await k, enc.encode(plain));
  return `${PREFIX}${b64(iv)}:${b64(ct)}`;
}

/** Decrypts a value from seal(); plain legacy values come back unchanged. Throws if the key is missing or wrong. */
export async function open(env: Env, stored: string): Promise<string> {
  if (!isEncrypted(stored)) return stored;
  const k = dataKey(env);
  if (!k) throw new Error('DATA_KEY is missing: encrypted data can’t be read.');
  const [ivPart, ctPart] = stored.slice(PREFIX.length).split(':');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(ivPart) }, await k, unb64(ctPart));
  return new TextDecoder().decode(pt);
}
