/** Authenticator-app codes (TOTP, RFC 6238: SHA-1, 6 digits, 30-second steps), as Google Authenticator and others use. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

/** A new random secret (160 bits), base32. */
export const newTotpSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

export const totpStep = (unix: number) => Math.floor(unix / 30);

async function codeAt(secret: string, step: number) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(4, step);
  new DataView(msg.buffer).setUint32(0, Math.floor(step / 2 ** 32));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * The step a code matches (now, or one step either side for clock drift), or null. Steps at or before `lastStep` were
 * used already and never match again.
 */
export async function matchTotp(secret: string, code: string, unix: number, lastStep = 0): Promise<number | null> {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = totpStep(unix);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    if ((await codeAt(secret, s)) === c) return s;
  }
  return null;
}

/** The link an authenticator app understands (tap on a phone, or type the secret in by hand). */
export const otpauthUri = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`ZeitMit admin:${email}`)}?secret=${secret}&issuer=${encodeURIComponent('ZeitMit admin')}&digits=6&period=30`;
