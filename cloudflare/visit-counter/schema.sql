-- Only aggregate counts. Existing rows are retained if this script runs again.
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
