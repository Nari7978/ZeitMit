-- Rate limits: one counter per key and hour (login codes per network and email, wrong codes, error reports).
-- Keys hold a hashed IP, never the address itself. Rows go after a day (cleanRateLimits).
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  win INTEGER NOT NULL,                  -- start of the window (unix seconds)
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, win)
);

-- Two-step login for admins: a code from an authenticator app after the email code.
CREATE TABLE IF NOT EXISTS admin_2fa (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,                  -- base32 TOTP secret, encrypted with DATA_KEY ("enc:v1:…") when it is set
  enabled_at INTEGER,                    -- NULL while it is being set up
  last_step INTEGER NOT NULL DEFAULT 0,  -- last accepted 30-second step, so a code can't be used twice
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- One-time recovery codes for a lost phone (hashed).
CREATE TABLE IF NOT EXISTS admin_recovery_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at INTEGER,
  PRIMARY KEY (user_id, code_hash)
);
