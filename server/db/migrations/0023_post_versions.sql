-- Pre-migration drafts are imported as one baseline. Never infer an earlier editor.
ALTER TABLE posts ADD COLUMN editor_uid INTEGER;
ALTER TABLE posts ADD COLUMN restored_from INTEGER;
CREATE TABLE post_versions (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  editor_uid INTEGER,
  saved_at TEXT NOT NULL,
  restored_from INTEGER,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  summary TEXT,
  tags TEXT,
  cover TEXT,
  meta_json TEXT,
  body TEXT,
  PRIMARY KEY(post_id,rev)
);
INSERT INTO post_versions(post_id,rev,editor_uid,saved_at,title,slug,summary,tags,cover,meta_json,body)
 SELECT id,rev,NULL,updated_at,title,slug,summary,tags,cover,meta_json,body FROM posts;
CREATE TRIGGER post_versions_initial AFTER INSERT ON posts BEGIN
 INSERT INTO post_versions VALUES (NEW.id,NEW.rev,NEW.uid,NEW.created_at,NULL,NEW.title,NEW.slug,
 NEW.summary,NEW.tags,NEW.cover,NEW.meta_json,NEW.body);
END;
-- Run in the very same statement as the optimistic write, including a restore.
CREATE TRIGGER post_versions_saved AFTER UPDATE OF rev ON posts WHEN NEW.rev<>OLD.rev BEGIN
 INSERT INTO post_versions VALUES(NEW.id,NEW.rev,NEW.editor_uid,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.restored_from,
 NEW.title,NEW.slug,NEW.summary,NEW.tags,NEW.cover,NEW.meta_json,NEW.body);
END;
