-- ID checks: a record of each decision, kept instead of the ID photos. Those are deleted as soon as the check is done
-- (GDPR data minimisation, and what the privacy notice promises). The record says who checked, when, which kind of
-- document it was and what they confirmed: no document number, no date of birth, no photo. It goes with the account.
CREATE TABLE id_checks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('customer', 'companion')),   -- a customer's ID check, or a companion application
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  doc_type TEXT CHECK (doc_type IN ('id-card', 'passport', 'residence-permit', 'driving-licence')),
  confirmed TEXT NOT NULL DEFAULT '[]',   -- what the admin ticked (JSON): genuine, adult, name, face
  reason TEXT,                             -- a rejection: what the person was told
  checked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX id_checks_user ON id_checks (user_id, created_at);

-- Warnings the team sent someone (from a ticket or their person page): how many, and when the last one went.
ALTER TABLE users ADD COLUMN warnings INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN warned_at INTEGER;
