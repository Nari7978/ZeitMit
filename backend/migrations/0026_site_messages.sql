-- Messages from the website (zeitmit website → POST /site/contact and /site/waitlist), listed in the admin panel.
--  * contact: status 'new' until the team marks it 'done'. Deleted 12 months after it was sent.
--  * waitlist: 'unconfirmed' until the person taps the link in the confirmation email (double opt-in), then
--    'confirmed'. One row per address. Unconfirmed ones are deleted after 30 days.
-- ip_hash: a salted hash of the sender's IP, only for the hourly limit; cleared after a day.
-- token_hash / sent_at: the waitlist confirmation link (stored hashed) and when it was last emailed.
CREATE TABLE site_messages (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('contact', 'waitlist')),
  status TEXT NOT NULL CHECK (status IN ('new', 'done', 'unconfirmed', 'confirmed')),
  topic TEXT,
  name TEXT,
  email TEXT NOT NULL,
  message TEXT,
  lang TEXT NOT NULL DEFAULT 'de',
  ip_hash TEXT,
  token_hash TEXT,
  sent_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  confirmed_at INTEGER
);
CREATE INDEX site_messages_list ON site_messages (kind, status, created_at);
CREATE INDEX site_messages_ip ON site_messages (ip_hash, kind, created_at) WHERE ip_hash IS NOT NULL;
CREATE INDEX site_messages_token ON site_messages (token_hash) WHERE token_hash IS NOT NULL;
CREATE UNIQUE INDEX site_messages_waitlist ON site_messages (email) WHERE kind = 'waitlist';
