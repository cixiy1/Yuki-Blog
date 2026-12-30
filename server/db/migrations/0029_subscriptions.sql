-- Snapshot article IDs at subscription time. A backdated new post still counts.
CREATE TABLE subscriptions (
 uid INTEGER NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('author','topic','tag')),
 label TEXT NOT NULL,
 baseline TEXT NOT NULL,
 created TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(uid,kind,label)
);
-- One receipt per article, independent of how many rules matched it.
CREATE TABLE subscription_reads (
 uid INTEGER NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
 slug TEXT NOT NULL,
 seen TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(uid,slug)
);
