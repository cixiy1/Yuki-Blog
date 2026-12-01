-- 站内访问统计：自建计数，替代第三方 abacus（30 次/10 秒/IP 限流，一次 /stats 首屏
-- 就要 67 个请求，必然 429）。
--
-- 数据模型：按「天 + 计数器名」聚合，一天一个 key 一行。
--   day = ''      表示累计行（总量），只增不减
--   day = Y-m-d   表示当天行
-- 这样既不会随着访问量线性增长行数，又能一条 SQL 拿到任意区间。
--
-- 计数器命名与原 abacus 保持一致，迁移历史数据时可以直接对照：
--   site               浏览量（站点累计）
--   site_<d>           浏览量（当日）
--   visits             访客（浏览器永久去重后的累计）
--   visits_<d>         访客（当日去重）
--   hits / hits_<d>    访问人次（完全不去重）
--   p_<postId>         单篇阅读量（day='' 累计）
CREATE TABLE IF NOT EXISTS stats_counter (
	name TEXT NOT NULL,
	day TEXT NOT NULL DEFAULT '',
	value INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY (name, day)
);

CREATE INDEX IF NOT EXISTS idx_stats_counter_name ON stats_counter(name);

-- 概览要按「一批日期」取行（IN 查询），主键是 (name, day)，day 在第二位用不上，
-- 单独给 day 建一条，避免一年后全表扫描。
CREATE INDEX IF NOT EXISTS idx_stats_counter_day ON stats_counter(day);

-- 阅读量按文章单独存，方便排行榜一次 query 取完并按值排序，
-- 不用像 abacus 那样发 26 个请求。
CREATE TABLE IF NOT EXISTS stats_post_view (
	post_id TEXT PRIMARY KEY,
	value INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 写入去重：同一个客户端对同一路径在一个时间窗口内只记一次。
-- 只存最近 2 小时，靠定时清理，避免无限增长。
CREATE TABLE IF NOT EXISTS stats_seen (
	client TEXT NOT NULL,
	path TEXT NOT NULL,
	last_at INTEGER NOT NULL,
	PRIMARY KEY (client, path)
);

CREATE INDEX IF NOT EXISTS idx_stats_seen_at ON stats_seen(last_at);
