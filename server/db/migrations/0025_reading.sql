-- Keep tombstones so an offline device cannot resurrect a removed favorite.
CREATE TABLE reading_state (
 uid INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('progress','shelf','list','preferences')),
 entry TEXT NOT NULL,
 value_json TEXT,
 version INTEGER NOT NULL,
 mutation TEXT NOT NULL,
 updated INTEGER NOT NULL,
 PRIMARY KEY(uid,kind,entry)
);
CREATE INDEX idx_reading_history ON reading_state(uid,updated DESC);
CREATE TABLE reading_days (
 uid INTEGER NOT NULL,
 day TEXT NOT NULL,
 slug TEXT NOT NULL,
 furthest REAL NOT NULL,
 PRIMARY KEY(uid,day,slug)
);
