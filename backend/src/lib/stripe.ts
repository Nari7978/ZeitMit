// Minimal Stripe REST client (no SDK needed on Workers). Active only when STRIPE_SECRET_KEY is set.
import type { Env } from '../types';

export const stripeOn = (env: Env) => !!env.STRIPE_SECRET_KEY;

/** Flattens { a: { b: 1 } } into Stripe's form encoding: a[b]=1. */
function form(params: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe<T>(env: Env, method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
  const base = env.STRIPE_API_BASE || 'https://api.stripe.com';
  const body = params ? form(params) : undefined;
  const url = method === 'GET' && body ? `${base}${path}?${body}` : `${base}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: method === 'POST' ? body?.toString() : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe: ${data.error?.message ?? res.status}`);
  return data;
}

export type CheckoutSession = { id: string; url: string; status?: 'open' | 'complete' | 'expired'; payment_status: 'paid' | 'unpaid' | 'no_payment_required'; payment_intent: string | { id: string; status: string } | null };

/**
 * Hosted Checkout page. Bookings use manual capture (money is authorised and held, then captured
 * when the meet code is entered); gifts are charged immediately.
 */
export function createCheckout(env: Env, o: { amount: number; name: string; ref: string; kind: 'booking' | 'gift'; origin: string; email?: string }) {
  const ret = `${o.origin}/payments/return?kind=${o.kind}&id=${encodeURIComponent(o.ref)}`;
  return stripe<CheckoutSession>(env, 'POST', '/v1/checkout/sessions', {
    mode: 'payment',
    line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: o.amount, product_data: { name: o.name } } } },
    ...(o.kind === 'booking' ? { payment_intent_data: { capture_method: 'manual', metadata: { ref: o.ref } } } : {}),
    metadata: { ref: o.ref, kind: o.kind },
    customer_email: o.email,
    success_url: `${ret}&status=success`,
    cancel_url: `${ret}&status=cancel`,
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
  }, `checkout-${o.ref}`);
}

export const getSession = (env: Env, id: string) =>
  stripe<CheckoutSession>(env, 'GET', `/v1/checkout/sessions/${id}`, { expand: { 0: 'payment_intent' } });

/** Closes an open Checkout page so it can't be paid any more. Fails if it's already paid or expired. */
export const expireSession = (env: Env, id: string) =>
  stripe<{ status: string }>(env, 'POST', `/v1/checkout/sessions/${id}/expire`, {});

/** Takes the held money when the meet code is confirmed. */
export const capture = (env: Env, paymentIntent: string) =>
  stripe<{ status: string }>(env, 'POST', `/v1/payment_intents/${paymentIntent}/capture`, {}, `capture-${paymentIntent}`);

/** Takes part of the held money (the rest of the hold goes back to the card), e.g. only the service fee. */
export const captureAmount = (env: Env, paymentIntent: string, amount: number) =>
  stripe<{ status: string }>(env, 'POST', `/v1/payment_intents/${paymentIntent}/capture`, { amount_to_capture: amount }, `capture-${paymentIntent}-${amount}`);

/** Releases a hold (customer is never charged). */
export const cancelIntent = (env: Env, paymentIntent: string) =>
  stripe<{ status: string }>(env, 'POST', `/v1/payment_intents/${paymentIntent}/cancel`, {}, `cancel-${paymentIntent}`);

/** Refunds money that was already taken (e.g. support refunds a completed or late-cancelled booking). */
export const refundPayment = (env: Env, paymentIntent: string) =>
  stripe<{ status: string }>(env, 'POST', '/v1/refunds', { payment_intent: paymentIntent }, `refund-${paymentIntent}`);

/** Status of the PaymentIntent behind a Checkout session: 'requires_capture' / 'succeeded' means paid. */
export function intentOf(s: CheckoutSession) {
  const pi = s.payment_intent;
  if (!pi) return null;
  return typeof pi === 'string' ? { id: pi, status: s.payment_status === 'paid' ? 'succeeded' : 'unknown' } : pi;
}

// ---------- Connect payouts (STRIPE_CONNECT) ----------
// "Separate charges and transfers": customers pay ZeitMit as now; a companion's earnings go to their own Stripe
// (Express) account as a transfer, and Stripe pays them out to their bank. Stripe checks the companion's identity and
// keeps their bank details. Without a Stripe key (tests, local), accounts and transfers are simulated.

export const connectOn = (env: Env) => env.STRIPE_CONNECT === 'on' || env.STRIPE_CONNECT === 'only';
export const connectOnly = (env: Env) => env.STRIPE_CONNECT === 'only';

export type ConnectAccount = { id: string; details_submitted?: boolean; payouts_enabled?: boolean; capabilities?: { transfers?: string } };
const testAccount = (id: string): ConnectAccount => ({ id, details_submitted: true, payouts_enabled: true, capabilities: { transfers: 'active' } });

/** Ready for transfers: onboarding finished, payouts and transfers switched on by Stripe. */
export const accountReady = (a: ConnectAccount) => !!a.details_submitted && !!a.payouts_enabled && a.capabilities?.transfers === 'active';

export function createConnectAccount(env: Env, o: { userId: string; email: string }) {
  if (!stripeOn(env)) return Promise.resolve(testAccount(`acct_test_${o.userId}`));
  return stripe<ConnectAccount>(env, 'POST', '/v1/accounts', {
    type: 'express', country: 'DE', email: o.email, business_type: 'individual',
    capabilities: { transfers: { requested: true } },
    business_profile: { product_description: 'Company for activities, booked through ZeitMit' },
    metadata: { user_id: o.userId },
  }, `connect-account-${o.userId}`);
}

/** Stripe's onboarding page for the account (identity and bank details); it sends the person back to `origin`. */
export function connectLink(env: Env, accountId: string, origin: string) {
  if (!stripeOn(env)) return Promise.resolve({ url: `${origin}/payouts/stripe-return?test=1` });
  return stripe<{ url: string }>(env, 'POST', '/v1/account_links', {
    account: accountId, type: 'account_onboarding', refresh_url: `${origin}/payouts/stripe-refresh`, return_url: `${origin}/payouts/stripe-return`,
  });
}

export function getConnectAccount(env: Env, accountId: string) {
  if (!stripeOn(env)) return Promise.resolve(testAccount(accountId));
  return stripe<ConnectAccount>(env, 'GET', `/v1/accounts/${accountId}`);
}

/** Sends a payout to the companion's Stripe account (once per payout, whatever happens to the request). */
export function transferTo(env: Env, o: { amount: number; accountId: string; payoutId: string }) {
  if (!stripeOn(env)) return Promise.resolve({ id: `tr_test_${o.payoutId}` });
  return stripe<{ id: string }>(env, 'POST', '/v1/transfers', {
    amount: o.amount, currency: 'eur', destination: o.accountId, transfer_group: o.payoutId, metadata: { payout_id: o.payoutId },
  }, `transfer-${o.payoutId}`);
}
