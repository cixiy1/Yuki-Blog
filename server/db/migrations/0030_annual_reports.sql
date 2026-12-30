-- Private reports are calculated on demand. Only explicit share actions write these rows.
CREATE TABLE annual_shares (
 uid INTEGER NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
 year INTEGER NOT NULL,
 version TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 sections TEXT NOT NULL,
 articles TEXT NOT NULL,
 created TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(uid, year)
);
-- Sharing only includes records present at confirmation. Removing history also
-- removes its contribution to the public aggregate.
CREATE TABLE annual_readings (
 uid INTEGER NOT NULL,
 year INTEGER NOT NULL,
 day TEXT NOT NULL,
 slug TEXT NOT NULL,
 near_end INTEGER NOT NULL CHECK(near_end IN (0,1)),
 PRIMARY KEY(uid,year,day,slug),
 FOREIGN KEY(uid,year) REFERENCES annual_shares(uid,year) ON DELETE CASCADE,
 FOREIGN KEY(uid,day,slug) REFERENCES reading_days(uid,day,slug) ON DELETE CASCADE
);
CREATE INDEX annual_history ON annual_readings(uid,day,slug);
