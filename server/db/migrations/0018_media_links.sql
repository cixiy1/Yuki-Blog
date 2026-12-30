-- 外链只记地址和用户主动选择的次数，按账号隔离。
CREATE TABLE media_links (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	uid INTEGER NOT NULL,
	url TEXT NOT NULL,
	uses INTEGER NOT NULL DEFAULT 1,
	last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
	UNIQUE(uid, url)
);
CREATE INDEX idx_media_links_recent ON media_links(uid,last_used_at);
