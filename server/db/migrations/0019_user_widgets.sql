CREATE TABLE user_widgets (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	uid INTEGER NOT NULL,
	name TEXT NOT NULL,
	source TEXT NOT NULL,
	published_source TEXT,
	sha TEXT,
	state TEXT NOT NULL CHECK(state IN ('draft','pending','publishing','published','rejected','archived')),
	revision INTEGER NOT NULL DEFAULT 1,
	note TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL DEFAULT (datetime('now')),
	UNIQUE(uid, name)
);
CREATE INDEX idx_widgets_queue ON user_widgets(state,updated_at);
