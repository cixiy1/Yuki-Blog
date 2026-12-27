/**
 * 站内访问统计：D1 存储 + 一次聚合查询。
 *
 * 为什么不用第三方计数服务（原来的 abacus）
 * ------------------------------------------
 * abacus 限流 30 次 / 10 秒 / IP，而 /stats 首屏需要「概览 11 + 趋势 30 + 排行 N 篇」
 * 共 60 多个请求，必然撞上 429，表现是数字停在「—」、日均和累计读不出来。
 * 既然本站已经有 D1，把计数搬进来：写完一次就能一次 query 把整页数字取回来。
 *
 * 口径（与原 abacus 版保持一致，历史数据可直接迁入）
 * ------------------------------------------------
 *   浏览量 site     同一客户端对同一路径 dedupeMinutes 内只记一次
 *   访客   visits   客户端区分首次访问和当日首次访问，服务端做短时去重
 *   人次   hits     完全不去重，每次打开都 +1
 *
 * 行数控制
 * --------
 * 计数器按「天 + 名字」聚合，一天一行；累计行 day = ''。
 * 不做「每次访问插一行」——那样 D1 行数会随访问量线性膨胀。
 */
import type { Context } from "hono";
import { statsConfig } from "@/config/statsConfig";
import type { AppEnv } from "../types";

/** 计数器名，与迁移 0016 的注释一一对应 */
const SITE = "site";
const VISITS = "visits";
const HITS = "hits";
const POST_PREFIX = "p_";

/** 访客去重的服务端兜底窗口（分钟） */
const UV_WINDOW_MINUTES = 5;

const MINUTE = 60_000;
const DAY = 86_400_000;
const UTC8 = 8 * 60 * MINUTE;

export type StatsToday = {
	date: string;
	pv: number;
	uv: number;
	pvToday: number;
	uvToday: number;
	hitsToday: number;
};

export type StatsWeek = {
	weekStart: string;
	weekEnd: string;
	pvWeek: number;
	uvWeek: number;
	hitsWeek: number;
	days: Array<{ date: string; pv: number; uv: number; hits: number }>;
};

export type StatsDaySeries = {
	dates: string[];
	values: number[];
};

export type StatsPostValue = {
	postId: string;
	value: number;
};

/**
 * 服务器时区。Cloudflare Workers 跑在 UTC，直接 `new Date()` 取日期会在
 * 北京时间 08:00 之前算成前一天，「今日浏览」就少一截。
 * 站主在东八区，这里固定按 UTC+8 算，和前端 `todayStr()` 一致。
 */
function dayString(now: number, offsetDays = 0): string {
	return new Date(now + UTC8 + offsetDays * DAY).toISOString().slice(0, 10);
}

function weekDates(now: number): string[] {
	const dow = (new Date(now + UTC8).getUTCDay() + 6) % 7;
	return Array.from({ length: dow + 1 }, (_, i) => dayString(now, i - dow));
}

// 同一批次先按旧标记判定是否计数，最后再写标记。中途失败时一起回滚，允许重试。
function markSeen(
	db: D1Database,
	client: string,
	key: string,
	now: number,
	cutoff: number,
) {
	return db
		.prepare(
			`INSERT INTO stats_seen (client, path, last_at) VALUES (?1, ?2, ?3)
		 ON CONFLICT(client, path) DO UPDATE SET last_at = ?3
		 WHERE stats_seen.last_at <= ?4`,
		)
		.bind(client, key, now, cutoff);
}

function visitorStatements(
	db: D1Database,
	client: string,
	day: string,
	now: number,
) {
	// 日标记与累计标记独立，短时间内跨过午夜也要计入新的一天。
	const key = day ? `__uv:${day}` : "__uv";
	const cutoff = now - UV_WINDOW_MINUTES * MINUTE;
	return [
		db
			.prepare(
				`INSERT INTO stats_counter (name, day, value)
			 SELECT ?1, ?2, 1 WHERE NOT EXISTS (
			   SELECT 1 FROM stats_seen WHERE client = ?3 AND path = ?4 AND last_at > ?5
			 )
			 ON CONFLICT(name, day) DO UPDATE SET value = value + 1, updated_at = datetime('now')`,
			)
			.bind(VISITS, day, client, key, cutoff),
		markSeen(db, client, key, now, cutoff),
	];
}

/** 访问人次每次都记，浏览量与文章阅读量共享同一个路径去重窗口。 */
export async function recordVisit(
	db: D1Database,
	options: {
		client: string;
		path: string;
		postId: string | null;
		uv: boolean;
		firstVisit: boolean;
	},
): Promise<{ counted: boolean; postViews?: number }> {
	const { client, path, postId, uv, firstVisit } = options;
	const now = Date.now();
	const today = dayString(now);
	const windowMs = Math.max(0, statsConfig.dedupeMinutes) * MINUTE;
	const cutoff = now - windowMs;
	const unseen = `NOT EXISTS (
		SELECT 1 FROM stats_seen WHERE client = ?1 AND path = ?2 AND last_at > ?3
	)`;
	const statements = [
		db
			.prepare(
				`INSERT INTO stats_counter (name, day, value)
			 VALUES (?1, '', 1), (?1, ?2, 1)
			 ON CONFLICT(name, day) DO UPDATE SET value = value + 1, updated_at = datetime('now')`,
			)
			.bind(HITS, today),
		db
			.prepare(
				`INSERT INTO stats_counter (name, day, value)
			 SELECT ?4, column1, 1 FROM (VALUES (''), (?5)) WHERE ${unseen}
			 ON CONFLICT(name, day) DO UPDATE SET value = value + 1, updated_at = datetime('now')`,
			)
			.bind(client, path, cutoff, SITE, today),
	];
	if (postId) {
		statements.push(
			db
				.prepare(
					`INSERT INTO stats_post_view (post_id, value)
			 SELECT ?4, 1 WHERE ${unseen}
			 ON CONFLICT(post_id) DO UPDATE SET value = value + 1, updated_at = datetime('now')
			 RETURNING value`,
				)
				.bind(client, path, cutoff, postId),
		);
	}
	if (windowMs > 0) statements.push(markSeen(db, client, path, now, cutoff));
	if (firstVisit) statements.push(...visitorStatements(db, client, "", now));
	if (uv) statements.push(...visitorStatements(db, client, today, now));
	if (Math.random() < 0.05) {
		const keepMs = Math.max(120 * MINUTE, windowMs);
		statements.push(
			db
				.prepare("DELETE FROM stats_seen WHERE last_at < ?1")
				.bind(now - keepMs),
		);
	}

	const [, page, article] = await db.batch<{ value: number }>(statements);
	const counted = (page.meta?.changes ?? 0) > 0;
	const postViews = postId && counted ? article.results?.[0]?.value : undefined;
	return { counted, postViews };
}

/** 一次拿齐整页需要的数字：总览 + 本周 + N 天序列 + 各篇阅读量 */
export async function readOverview(
	db: D1Database,
	options: { trendDays: number },
): Promise<{
	totals: StatsToday;
	week: StatsWeek;
	series: StatsDaySeries;
	posts: StatsPostValue[];
}> {
	const now = Date.now();
	const today = dayString(now);
	const dates = weekDates(now);
	const trendDates: string[] = [];
	for (let i = options.trendDays - 1; i >= 0; i--)
		trendDates.push(dayString(now, -i));

	const allDays = Array.from(new Set([...dates, ...trendDates]));

	// 一次取出所需的所有「按天」行，再在内存里归并，避免 N 个请求
	const dayRows = await db
		.prepare(
			`SELECT name, day, value FROM stats_counter
			  WHERE day IN (${allDays.map((_, i) => `?${i + 1}`).join(",")})`,
		)
		.bind(...allDays)
		.all<{ name: string; day: string; value: number }>();

	const totalsRows = await db
		.prepare(
			"SELECT name, value FROM stats_counter WHERE day = '' AND name IN ('site','visits','hits')",
		)
		.all<{ name: string; value: number }>();

	const postRows = await db
		.prepare("SELECT post_id, value FROM stats_post_view")
		.all<{ post_id: string; value: number }>();

	const daily = new Map<string, number>();
	for (const row of dayRows.results ?? []) {
		daily.set(`${row.day}|${row.name}`, Number(row.value) || 0);
	}
	const pick = (day: string, name: string) => daily.get(`${day}|${name}`) ?? 0;

	const totalsMap = new Map<string, number>();
	for (const row of totalsRows.results ?? []) {
		totalsMap.set(row.name, Number(row.value) || 0);
	}

	const weekDays = dates.map((d) => ({
		date: d,
		pv: pick(d, SITE),
		uv: pick(d, VISITS),
		hits: pick(d, HITS),
	}));

	return {
		totals: {
			date: today,
			pv: totalsMap.get(SITE) ?? 0,
			uv: totalsMap.get(VISITS) ?? 0,
			pvToday: pick(today, SITE),
			uvToday: pick(today, VISITS),
			hitsToday: pick(today, HITS),
		},
		week: {
			weekStart: dates[0] ?? today,
			weekEnd: dates[dates.length - 1] ?? today,
			pvWeek: weekDays.reduce((sum, r) => sum + r.pv, 0),
			uvWeek: weekDays.reduce((sum, r) => sum + r.uv, 0),
			hitsWeek: weekDays.reduce((sum, r) => sum + r.hits, 0),
			days: weekDays,
		},
		series: {
			dates: trendDates,
			values: trendDates.map((d) => pick(d, SITE)),
		},
		posts: (postRows.results ?? []).map((row) => ({
			postId: row.post_id,
			value: Number(row.value) || 0,
		})),
	};
}

/** 单篇阅读量（文章页角标用） */
export async function readPostValues(
	db: D1Database,
	ids: string[],
): Promise<StatsPostValue[]> {
	if (ids.length === 0) return [];
	const rows = await db
		.prepare(
			`SELECT post_id, value FROM stats_post_view
			  WHERE post_id IN (${ids.map((_, i) => `?${i + 1}`).join(",")})`,
		)
		.bind(...ids)
		.all<{ post_id: string; value: number }>();
	return (rows.results ?? []).map((row) => ({
		postId: row.post_id,
		value: Number(row.value) || 0,
	}));
}

export { POST_PREFIX };

/** 路由层用：从请求头算一个稳定的客户端标识，用于去重 */
export function clientKey(c: Context<AppEnv>): string {
	const cf = (c.req.raw as Request & { cf?: { connectingIp?: string } }).cf;
	const ip =
		cf?.connectingIp ??
		c.req.header("cf-connecting-ip") ??
		c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
		"";
	const ua = c.req.header("user-agent") ?? "";
	// IP + UA 组合：同一 NAT 下不同浏览器能区分开，也不至于把一个个人当成一片
	return `${ip}|${ua.slice(0, 120)}`;
}
