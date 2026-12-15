-- Safer meet-ups: both sides know who they're meeting.
-- * The ID check's second photo is now a selfie of just the face (app 1.3.15 on). After approval it's kept as the
--   customer's verified photo, which companions they book see. The ID document is still deleted after the check, and
--   a selfie holding the ID (older apps) is deleted as before.
-- * "I'm here": when they arrive, each side takes a selfie before the meet code. The selfie and the location are only
--   for the ZeitMit team (a report, or a meet code that was never entered) and are deleted 7 days after the meet-up,
--   or after 30 days when someone reported a problem or the payment still waits for a decision.
-- * A report can name the booking it's about ("Not the person from the profile").
-- SQLite can't change the CHECK on photos.kind, so the photos table is rebuilt to allow 'face' and 'arrival', as in
-- 0011. Nothing references photos by foreign key; its own owner_id → users cascade stays as it was.

PRAGMA defer_foreign_keys = true;

CREATE TABLE photos_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('avatar', 'companion', 'gallery', 'id', 'face', 'arrival')),
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  data TEXT NOT NULL,                     -- base64
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO photos_new (id, owner_id, kind, mime, data, created_at)
  SELECT id, owner_id, kind, mime, data, created_at FROM photos;
DROP TABLE photos;
ALTER TABLE photos_new RENAME TO photos;
CREATE INDEX photos_owner ON photos(owner_id, kind);

-- The customer's face, checked against their ID by the team (a photo of kind 'face').
ALTER TABLE users ADD COLUMN verified_photo_id TEXT;

CREATE TABLE arrivals (
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('customer', 'companion')),
  user_id TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  photo_id TEXT,                          -- the arrival selfie (kind 'arrival'); NULL when skipped or cleared
  skipped TEXT,                           -- why there's no selfie: 'no-camera' | 'declined'
  lat REAL, lng REAL, accuracy REAL,      -- where they were, if they allowed it
  cleared_at INTEGER,                     -- when the selfie and location were deleted
  PRIMARY KEY (booking_id, side)
);
CREATE INDEX arrivals_user ON arrivals (user_id);

ALTER TABLE reports ADD COLUMN booking_id TEXT;
CREATE INDEX reports_booking ON reports (booking_id);
