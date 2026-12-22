-- One row per city, or one per country for readers whose city a proxy hides (approx = 1).
-- No IP addresses. A row with hidden = 1 is left out of the map until a new visit revives it.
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
