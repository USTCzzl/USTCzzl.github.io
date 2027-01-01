-- Visitor totals. Existing rows are retained if this script runs again.
CREATE TABLE IF NOT EXISTS daily_visitors (
  day TEXT PRIMARY KEY NOT NULL,
  visitors INTEGER NOT NULL DEFAULT 0 CHECK (visitors >= 0)
);

CREATE TABLE IF NOT EXISTS site_visitors (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  total INTEGER NOT NULL CHECK (total >= 0)
);

-- Start once from the verified Vercount site_uv value on 2026-12-30 (UTC+8).
INSERT INTO site_visitors(id, total) VALUES (1, 31) ON CONFLICT(id) DO NOTHING;

-- One row per city, or one per country for readers whose city a proxy hides (approx = 1).
-- Readers only get sums per country. A row with hidden = 1 is left out until a new visit revives it.
CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  approx INTEGER NOT NULL DEFAULT 0,
  visits INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS places_by_visits ON places (visits DESC, last_seen DESC);

-- Single visits, for the site owner only (GET /log). The Worker deletes entries after 30 days.
-- The place is that of the IP address. clock is the country of the reader's time zone, if another.
CREATE TABLE IF NOT EXISTS visit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  ip TEXT NOT NULL,
  city TEXT NOT NULL,
  region TEXT NOT NULL,
  country TEXT NOT NULL,
  network TEXT NOT NULL,
  clock TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visit_log_by_time ON visit_log (at);
