-- SOS that works at any in-person meet-up (check-in or not), reaches the trusted contact by email (free), and is
-- counted for the admin panel. The trusted contact can be saved for next time: name, phone and an optional email.
ALTER TABLE users ADD COLUMN trusted_name TEXT;
ALTER TABLE users ADD COLUMN trusted_phone TEXT;
ALTER TABLE users ADD COLUMN trusted_email TEXT;
ALTER TABLE checkins ADD COLUMN contact_email TEXT;

CREATE TABLE IF NOT EXISTS sos_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  booking_id TEXT,                     -- the meet-up it happened at (NULL: none found)
  checkin_id TEXT,                     -- its check-in (one is started for the SOS when none was running)
  lat REAL,                            -- where (removed after 30 days, like a check-in's location after an SOS)
  lng REAL,
  loc_at INTEGER,
  contact_name TEXT,
  contact_mail INTEGER,                -- the automatic email to the trusted contact: NULL none (no address), 1 sent, 0 failed
  ticket_id TEXT,
  presses INTEGER NOT NULL DEFAULT 1,  -- pressed again within 10 minutes: the same SOS, counted here
  safe_at INTEGER,                     -- "I'm safe now"
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS sos_events_user ON sos_events (user_id, created_at);
CREATE INDEX IF NOT EXISTS sos_events_time ON sos_events (created_at);
