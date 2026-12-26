-- Faster safety lookups: reports about a person, and who blocked them (both were full table scans).
CREATE INDEX IF NOT EXISTS reports_target ON reports (target_id);
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks (blocked_id);

-- Account deletion requests (GDPR: done within a month): when the person asked, so the team sees them with a due date
-- and the app treats the account as gone (not just suspended).
ALTER TABLE users ADD COLUMN delete_requested_at INTEGER;
CREATE INDEX IF NOT EXISTS users_delete_requested ON users (delete_requested_at) WHERE delete_requested_at IS NOT NULL;

-- A copy of each invoice as it was sent (subject and text), kept with the invoice for as long as tax law requires,
-- also after the booking or account behind it is gone.
ALTER TABLE invoices ADD COLUMN snapshot TEXT;

-- Errors the app ran into (no personal content), kept 30 days so the team can fix crashes.
CREATE TABLE IF NOT EXISTS client_errors (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT '',
  screen TEXT NOT NULL DEFAULT '',
  fatal INTEGER NOT NULL DEFAULT 0,
  app_version TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS client_errors_created ON client_errors (created_at);

-- Emails sent per day (Berlin date), to see how close the email service's daily limit is.
CREATE TABLE IF NOT EXISTS email_daily (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0
);
