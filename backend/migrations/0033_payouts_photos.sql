-- Stripe Connect payouts (STRIPE_CONNECT variable "on" or "only"): a companion's own Stripe account (Express). ZeitMit
-- sends their earnings there as a transfer; Stripe checks who they are, keeps their bank details and pays them out.
CREATE TABLE IF NOT EXISTS connect_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,        -- details submitted, payouts and transfers enabled
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- How a payout is sent: 'bank' (a bank transfer by hand, as before) or 'stripe' (a transfer to their Stripe account).
ALTER TABLE payouts ADD COLUMN method TEXT NOT NULL DEFAULT 'bank';
ALTER TABLE payouts ADD COLUMN transfer_id TEXT;

-- Photos move to object storage (R2) once a PHOTOS bucket is bound to the Worker; until then, and for older photos until
-- the hourly job has moved them, they stay in the database as before.
ALTER TABLE photos ADD COLUMN storage TEXT NOT NULL DEFAULT 'd1';

-- Small bits of state for background jobs (e.g. where the photo clean-up left off).
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
