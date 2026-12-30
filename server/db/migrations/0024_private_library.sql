-- Private documents never enter the Git/ASSETS pipeline. Sharing is read-only.
CREATE TABLE library_documents (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('note','article')),
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 rev INTEGER NOT NULL DEFAULT 1,
 restored_from INTEGER,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_library_owner ON library_documents(owner,updated_at);
CREATE TABLE library_access (
 doc_id INTEGER NOT NULL REFERENCES library_documents(id) ON DELETE CASCADE,
 uid INTEGER NOT NULL,
 PRIMARY KEY(doc_id,uid)
);
CREATE INDEX idx_library_reader ON library_access(uid,doc_id);
CREATE TABLE library_files (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 doc_id INTEGER NOT NULL REFERENCES library_documents(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 mime TEXT NOT NULL,
 bytes INTEGER NOT NULL,
 data TEXT NOT NULL
);
CREATE INDEX idx_library_files ON library_files(doc_id);
CREATE TABLE library_versions (
 doc_id INTEGER NOT NULL REFERENCES library_documents(id) ON DELETE CASCADE,
 rev INTEGER NOT NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 kind TEXT NOT NULL,
 saved_at TEXT NOT NULL,
 restored_from INTEGER,
 PRIMARY KEY(doc_id,rev)
);
CREATE TRIGGER library_initial AFTER INSERT ON library_documents BEGIN
 INSERT INTO library_versions VALUES(NEW.id,NEW.rev,NEW.title,NEW.body,NEW.kind,NEW.updated_at,NULL);
END;
CREATE TRIGGER library_saved AFTER UPDATE OF rev ON library_documents WHEN NEW.rev<>OLD.rev BEGIN
 INSERT INTO library_versions VALUES(NEW.id,NEW.rev,NEW.title,NEW.body,NEW.kind,NEW.updated_at,NEW.restored_from);
END;
