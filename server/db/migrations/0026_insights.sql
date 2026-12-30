-- Anonymous starts. A random id is retained briefly for idempotency and used
-- only to credit a finish to the same article and day as its start.
CREATE TABLE insight_open (
 token TEXT PRIMARY KEY, slug TEXT NOT NULL, day TEXT NOT NULL,
 opened INTEGER NOT NULL, finished INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX insight_open_expires ON insight_open(opened);
CREATE TABLE insight_posts (
 day TEXT NOT NULL, slug TEXT NOT NULL, starts INTEGER NOT NULL DEFAULT 0,
 finishes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,slug)
);
-- Independent marginal counts; never associate country or origin with an id.
CREATE TABLE insight_counts (
 day TEXT NOT NULL, dimension TEXT NOT NULL, label TEXT NOT NULL,
 n INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day,dimension,label)
);
CREATE TRIGGER insight_start AFTER INSERT ON insight_open
BEGIN
 INSERT INTO insight_posts(day,slug,starts) VALUES (NEW.day,NEW.slug,1)
 ON CONFLICT(day,slug) DO UPDATE SET starts=starts+1;
END;
CREATE TRIGGER insight_finish AFTER UPDATE OF finished ON insight_open
WHEN OLD.finished=0 AND NEW.finished=1
BEGIN
 UPDATE insight_posts SET finishes=finishes+1 WHERE slug=NEW.slug AND day=NEW.day;
END;
