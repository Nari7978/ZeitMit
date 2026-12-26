-- Support desk: everything that needs the ZeitMit team becomes a ticket with a number (ZT-1001), a priority, a reply
-- deadline and a history. The server opens them (reports, SOS and missed check-ins, safety feedback with a concern,
-- flagged chat messages, payments that wait for a decision, website messages) and people open them in the app (Help &
-- support). The person who raised a ticket sees its public messages in the app; internal notes stay with the team.

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN ('safety', 'report', 'feedback', 'payment', 'account', 'website', 'other')),
  priority TEXT NOT NULL CHECK (priority IN ('urgent', 'high', 'normal', 'low')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'open', 'waiting', 'resolved')),
  subject TEXT NOT NULL,
  -- What opened it, and the row it came from, so each report, check-in or message makes one ticket only:
  -- report · not-same-person · feedback · checkin · flagged-chat · payment-held · video-settle · website · app · team
  source TEXT NOT NULL,
  source_ref TEXT,
  requester_id TEXT REFERENCES users(id) ON DELETE SET NULL,  -- who raised it and gets the replies (NULL: the system)
  requester_email TEXT,                                       -- a website visitor: replies go by email
  requester_name TEXT,
  about_id TEXT REFERENCES users(id) ON DELETE SET NULL,      -- the person it's about
  booking_id TEXT,                                            -- the booking it concerns (bookings can be deleted)
  due_at INTEGER,                                             -- reply deadline; NULL while waiting on them or resolved
  rating INTEGER,                                             -- "Did this solve it?": 1 yes, 0 no
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  resolved_at INTEGER,
  last_public_at INTEGER,                                     -- newest message the requester can see
  seen_at INTEGER                                             -- when the requester last opened it
);
CREATE UNIQUE INDEX tickets_source ON tickets (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX tickets_queue ON tickets (status, priority, due_at);
CREATE INDEX tickets_requester ON tickets (requester_id, updated_at);
CREATE INDEX tickets_about ON tickets (about_id);
CREATE INDEX tickets_booking ON tickets (booking_id);

-- A ticket's history. message: from the requester · reply: from the team · auto: an automatic reply (both public);
-- note: internal · system: what happened (opened, priority or status changed) · action: refund, release, warning…
CREATE TABLE ticket_events (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('message', 'reply', 'auto', 'note', 'system', 'action')),
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX ticket_events_ticket ON ticket_events (ticket_id, created_at);
