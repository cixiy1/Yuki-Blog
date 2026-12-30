-- Bridge the delay between a Git commit and the new static asset manifest.
CREATE TABLE media_changes (
 path TEXT PRIMARY KEY,
 entry TEXT,
 changed_at INTEGER NOT NULL
);
CREATE INDEX idx_media_changes ON media_changes(changed_at);
