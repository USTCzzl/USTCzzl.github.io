-- Add only the aggregate counter. The legacy table, if present, is left untouched.
CREATE TABLE IF NOT EXISTS daily_visitors (
  day TEXT PRIMARY KEY NOT NULL,
  visitors INTEGER NOT NULL DEFAULT 0 CHECK (visitors >= 0)
);
