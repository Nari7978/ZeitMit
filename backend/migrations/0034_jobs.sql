-- Job postings (admin panel → Jobs) shown on the website's Careers page, and the applications sent from there.
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  title_de TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'full_time',   -- full_time | part_time | mini_job | working_student | internship | freelance
  place TEXT NOT NULL DEFAULT '',           -- where: "Berlin", "Remote (Germany)", "Berlin · hybrid"
  text_de TEXT NOT NULL DEFAULT '',
  text_en TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',     -- draft (only in the admin panel) | open (on the website) | closed
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  opened_at INTEGER,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status, opened_at);

CREATE TABLE IF NOT EXISTS job_applications (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  link TEXT,                                -- LinkedIn, portfolio or CV link (optional)
  message TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'de',
  status TEXT NOT NULL DEFAULT 'new',       -- new | reviewing | declined | hired
  ip_hash TEXT,                             -- the sender (hashed), for the hourly limit; forgotten after a day
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at INTEGER                        -- when it was declined or hired (deleted 6 months later)
);
CREATE INDEX IF NOT EXISTS job_applications_job ON job_applications (job_id, created_at);
CREATE INDEX IF NOT EXISTS job_applications_status ON job_applications (status, created_at);
CREATE INDEX IF NOT EXISTS job_applications_ip ON job_applications (ip_hash, created_at);
