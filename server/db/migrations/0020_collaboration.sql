-- A draft grant must never turn into Git write access on publication.
-- post_id = 0 identifies an explicitly shared repository article.
CREATE TABLE member_access (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  post_id INTEGER NOT NULL DEFAULT 0,
  uid INTEGER NOT NULL,
  invited_by INTEGER NOT NULL,
  org_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','declined','revoked')),
  generation INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(slug,post_id,uid)
);
INSERT INTO member_access(id,slug,post_id,uid,invited_by,status,created_at,updated_at)
 SELECT c.id,c.slug,CASE WHEN p.repo_path LIKE 'inbox/%' THEN p.id ELSE 0 END,
        c.uid,c.invited_by,c.status,c.created_at,c.updated_at
 FROM post_collaborators c LEFT JOIN posts p ON p.slug=c.slug;
DROP TABLE post_collaborators;
ALTER TABLE member_access RENAME TO post_collaborators;
CREATE INDEX idx_post_collab_uid ON post_collaborators(uid,status);
CREATE INDEX idx_post_collab_group ON post_collaborators(org_id,uid);
CREATE TABLE org_post_shares (
  slug TEXT NOT NULL,
  post_id INTEGER NOT NULL,
  org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  invited_by INTEGER NOT NULL,
  PRIMARY KEY(slug,post_id,org_id)
);
CREATE TABLE post_presence (
  slug TEXT NOT NULL,
  post_id INTEGER NOT NULL,
  uid INTEGER NOT NULL,
  tab TEXT NOT NULL,
  cursor_start INTEGER,
  cursor_end INTEGER,
  seen INTEGER NOT NULL,
  PRIMARY KEY (slug,post_id,uid,tab)
);
CREATE INDEX idx_presence_seen ON post_presence(seen);

-- Opt-in sync produces invitations only. Never re-invite someone who declined or was removed.
CREATE TRIGGER shared_org_join AFTER INSERT ON org_members BEGIN
  INSERT OR IGNORE INTO post_collaborators(slug,post_id,uid,invited_by,org_id)
    SELECT s.slug,s.post_id,NEW.uid,s.invited_by,s.org_id
    FROM org_post_shares s JOIN orgs o ON o.id=s.org_id AND o.status='active'
    JOIN users u ON u.uid=NEW.uid AND u.status='active'
    JOIN users sender ON sender.uid=s.invited_by AND sender.status='active'
    WHERE s.org_id=NEW.org_id AND s.invited_by<>NEW.uid
      AND (sender.role='admin' OR EXISTS (SELECT 1 FROM org_members WHERE uid=sender.uid AND org_id=NEW.org_id))
      AND NOT EXISTS (SELECT 1 FROM posts WHERE id=s.post_id AND uid=NEW.uid)
      AND (SELECT count(*) FROM post_collaborators c WHERE c.slug=s.slug AND c.post_id=s.post_id AND c.status IN ('active','pending'))<8;
END;
CREATE TRIGGER shared_org_leave AFTER DELETE ON org_members BEGIN
  UPDATE post_collaborators SET status='revoked', updated_at=datetime('now')
    WHERE org_id=OLD.org_id AND uid=OLD.uid AND status IN ('pending','active');
  DELETE FROM org_post_shares WHERE org_id=OLD.org_id AND invited_by=OLD.uid;
END;
CREATE TRIGGER shared_org_stop AFTER UPDATE OF status ON orgs WHEN NEW.status<>'active' BEGIN
  UPDATE post_collaborators SET status='revoked', updated_at=datetime('now')
    WHERE org_id=OLD.id AND status IN ('pending','active');
  DELETE FROM org_post_shares WHERE org_id=OLD.id;
END;
CREATE TRIGGER presence_revoke AFTER UPDATE OF status ON post_collaborators WHEN NEW.status<>'active' BEGIN
  DELETE FROM post_presence WHERE slug=OLD.slug AND post_id=OLD.post_id AND uid=OLD.uid;
END;
CREATE TRIGGER shared_draft_rename AFTER UPDATE OF slug ON posts WHEN NEW.slug<>OLD.slug BEGIN
  UPDATE post_collaborators SET slug=NEW.slug WHERE post_id=OLD.id;
  UPDATE org_post_shares SET slug=NEW.slug WHERE post_id=OLD.id;
  DELETE FROM post_presence WHERE post_id=OLD.id;
END;
CREATE TRIGGER shared_draft_published AFTER UPDATE OF status ON posts WHEN NEW.status IN ('published','archived') BEGIN
  UPDATE post_collaborators SET status='revoked',updated_at=datetime('now') WHERE post_id=OLD.id AND status IN ('pending','active');
  DELETE FROM org_post_shares WHERE post_id=OLD.id;
  DELETE FROM post_presence WHERE post_id=OLD.id;
END;
CREATE TRIGGER shared_draft_removed AFTER DELETE ON posts BEGIN
  UPDATE post_collaborators SET status='revoked',updated_at=datetime('now') WHERE post_id=OLD.id AND status IN ('pending','active');
  DELETE FROM org_post_shares WHERE post_id=OLD.id;
  DELETE FROM post_presence WHERE post_id=OLD.id;
END;
