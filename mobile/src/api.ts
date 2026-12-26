// Thin client for the ZeitMit API (backend/). Base URL can be overridden with EXPO_PUBLIC_API_URL.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { nativeCalls } from '../modules/zeitmit-calls';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://zeitmit-api.zeitmit.workers.dev').replace(/\/$/, '');
/** The public website (terms, privacy, contact form). */
export const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? 'https://zeitmit.pages.dev').replace(/\/$/, '');

const TOKEN_KEY = 'zeitmit.session';
let token: string | null = null;

export const tokenStore = {
  async load() {
    try {
      token = Platform.OS === 'web' ? globalThis.localStorage?.getItem(TOKEN_KEY) ?? null : await SecureStore.getItemAsync(TOKEN_KEY);
    } catch {
      token = null;
    }
    // Android: notifications can decline a request or turn Free now off without opening the app.
    nativeCalls.configure(API_URL, token);
    return token;
  },
  async save(t: string | null) {
    token = t;
    nativeCalls.configure(API_URL, t);
    try {
      if (Platform.OS === 'web') {
        if (t) globalThis.localStorage?.setItem(TOKEN_KEY, t);
        else globalThis.localStorage?.removeItem(TOKEN_KEY);
      } else if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
      else await SecureStore.deleteItemAsync(TOKEN_KEY);
    } catch {
      // Storage unavailable: the session just won't survive a restart.
    }
  },
  get: () => token,
};

export class ApiError extends Error {
  /** `code`: what kind of refusal, when the server says (e.g. `meet_code`). */
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** Called when the server rejects the session (expired or deleted). */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };
/** Called when the server says the account is suspended: the app shows why instead of failing everywhere. */
let onSuspended: () => void = () => {};
export const setSuspendedHandler = (fn: () => void) => { onSuspended = fn; };

/** How long a request may take before the app gives up and says so (uploads get longer). */
const TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 45_000;
const SLOW = 'The connection is slow. Please try again.';
const OFFLINE = 'No connection. Check your internet and try again.';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

async function send(method: Method, path: string, body: unknown, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(API_URL + path, {
      method,
      // API version 3: booking statuses as they are (declined, expired, time taken), not folded into "cancelled".
      headers: { 'Content-Type': 'application/json', 'X-ZeitMit-Api': '3', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, ctrl.signal.aborted ? SLOW : OFFLINE, ctrl.signal.aborted ? 'timeout' : 'offline');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the API. Every request gives up after 15 seconds (45 for photo uploads) with a clear message instead of a
 * spinner that never ends. Reads (GET) are tried once more after a dropped connection; changes never are, so nothing
 * is booked or paid twice.
 */
export async function api<T = unknown>(method: Method, path: string, body?: unknown): Promise<T> {
  const timeoutMs = path.startsWith('/photos') && method === 'POST' ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS;
  let res: Response;
  try {
    res = await send(method, path, body, timeoutMs);
  } catch (e) {
    if (method !== 'GET' || !(e instanceof ApiError)) throw e;
    await new Promise((r) => setTimeout(r, 800));
    res = await send(method, path, body, timeoutMs);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    if (res.status === 403 && data?.code === 'suspended' && token) onSuspended();
    throw new ApiError(res.status, data?.error ?? 'Something went wrong. Please try again.', data?.code);
  }
  return data as T;
}

/**
 * The address of a live connection (chat, calls, live updates). WebSockets can't send headers, so the token goes in the
 * address: a two-minute ticket rather than the 30-day session, so it's worthless if it ends up in a log.
 */
export async function wsUrl(path: string) {
  let t = token ?? '';
  try {
    t = (await api<{ ticket: string }>('POST', '/me/ws-ticket')).ticket || t;
  } catch {
    // An older server without tickets: fall back to the session (still works there).
  }
  return `${API_URL.replace(/^http/, 'ws')}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(t)}`;
}
