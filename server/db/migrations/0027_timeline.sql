-- Only active site maintainers can augment the public site history.
CREATE TABLE IF NOT EXISTS timeline_entries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 uid INTEGER NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
 day TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('life','award','competition','technology','project')),
 title TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 href TEXT NOT NULL DEFAULT '',
 visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS timeline_owner ON timeline_entries(uid, day DESC);
