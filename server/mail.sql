CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS inboxes (
  owner TEXT PRIMARY KEY, connection TEXT UNIQUE NOT NULL
);
