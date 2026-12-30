-- Keep a verified selection and nearby words so that moving a paragraph is safe.
CREATE TABLE annotations (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 uid INTEGER NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
 slug TEXT NOT NULL,
 kind TEXT NOT NULL CHECK (kind IN ('note','erratum')),
 passage TEXT NOT NULL,
 quote TEXT NOT NULL,
 position INTEGER NOT NULL,
 prefix TEXT NOT NULL,
 suffix TEXT NOT NULL,
 body TEXT NOT NULL,
 suggestion TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL CHECK (status IN ('pending','accepted','rejected')),
 created TEXT NOT NULL DEFAULT (datetime('now')),
 decided_by INTEGER,
 decided_at TEXT
);
CREATE INDEX annotations_article ON annotations(slug,id DESC);
CREATE INDEX annotations_reader ON annotations(uid,id DESC);
