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
 *   访客   visits   客户端永久去重（localStorage 记一个「已计过」标记）
 *   人次   hits     完全不去重，每次打开都 +1
 *
 * 行数控制
 * --------
 * 计数器按「天 + 名字」聚合，一天一行；累计行 day = ''。
 * 不做「每次访问插一行」——那样 D1 行数会随访问量线性膨胀。
 */
import type { Context } from "hono";
import type { AppEnv } from "../types";

/** 计数器名，与迁移 0016 的注释一一对应 */
const SITE = "site";
const VISITS = "visits";
const HITS = "hits";
const POST_PREFIX = "p_";

/** 去重窗口（分钟）。与原 statsConfig.dedupeMinutes 默认值保持一致 */
const DEDUPE_MINUTES = 30;

/** 访客去重的服务端兜底窗口（分钟） */
const UV_WINDOW_MINUTES = 5;

/** stats_seen 表只保留最近这么久，超出的在写入时顺手清掉 */
const SEEN_TTL_SECONDS = 2 * 60 * 60;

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
 * 站主在东八区，这里固定按 UTC+8 算，和前端 `todayStr()` 的本地日期一致。
 */
function dayString(offsetDays = 0): string {
	const ms = Date.now() + 8 * 3600 * 1000 + offsetDays * 86400 * 1000;
	const d = new Date(ms);
	const y = d.getUTCFullYear();
	const m = d.getUTCMonth() + 1;
	const day = d.getUTCDate();
	return `${y}-${m < 10 ? "0" + m : m}-${day < 10 ? "0" + day : day}`;
}

/** 周一为一周起点，与前端 getWeekTotals() 一致 */
function weekDates(): string[] {
	const ms = Date.now() + 8 * 3600 * 1000;
	const dow = (new Date(ms).getUTCDay() + 6) % 7; // 0 = 周一
	const out: string[] = [];
	for (let i = 0; i <= dow; i++) out.push(dayString(i - dow));
	return out;
}

/**
 * 同一个计数器名在「累计行」与「当日行」同时 +N。
 * 用 ON CONFLICT 做自增，避免读-改-写之间的竞态（两个请求同时读 10 都写 11）。
 */
function bumpStatement(db: D1Database, name: string, day: string, delta = 1) {
	return db
		.prepare(
			`INSERT INTO stats_counter (name, day, value, updated_at)
			 VALUES (?1, ?2, ?3, datetime('now'))
			 ON CONFLICT(name, day) DO UPDATE SET
			   value = value + ?3,
			   updated_at = datetime('now')`,
		)
		.bind(name, day, delta);
}

/**
 * 去重判定：只有「该客户端在窗口内没访问过这个路径」才允许计数。
 *
 * 用一条 SQL 完成，避免先查后写：
 *   INSERT ... ON CONFLICT DO UPDATE ... WHERE last_at < 截止时间
 * 冲突且不满足 WHERE 时不更新，此时 meta.changes === 0 ⇒ 判定为重复访问。
 */
async function claimVisit(
	db: D1Database,
	client: string,
	path: string,
): Promise<boolean> {
	const cutoff = Date.now() - DEDUPE_MINUTES * 60 * 1000;
	const res = await db
		.prepare(
			`INSERT INTO stats_seen (client, path, last_at)
			 VALUES (?1, ?2, ?3)
			 ON CONFLICT(client, path) DO UPDATE SET last_at = ?3
			 WHERE stats_seen.last_at < ?4`,
		)
		.bind(client, path, Date.now(), cutoff)
		.run();
	return (res.meta?.changes ?? 0) > 0;
}

/**
 * 访客去重的服务端兜底：同一客户端 5 分钟内只认一次访客 +1。
 *
 * 前端已经按 localStorage 做了「累计一次 / 当天一次」，但 curl、脚本、
 * 或者清过 storage 的浏览器都会绕过它。用一个独立路径名占位，
 * 与浏览量的去重互不影响。
 */
async function claimUv(db: D1Database, client: string): Promise<boolean> {
	const cutoff = Date.now() - UV_WINDOW_MINUTES * 60 * 1000;
	const res = await db
		.prepare(
			`INSERT INTO stats_seen (client, path, last_at)
			 VALUES (?1, '__uv', ?2)
			 ON CONFLICT(client, path) DO UPDATE SET last_at = ?2
			 WHERE stats_seen.last_at < ?3`,
		)
		.bind(client, Date.now(), cutoff)
		.run();
	return (res.meta?.changes ?? 0) > 0;
}

/**
 * 记录一次访问。
 *
 * @param client   去重用的客户端标识（由路由层从请求头算出，见 clientKey()）
 * @param path     规范化的路径（小写、去尾斜杠）
 * @param postId   当前文章 id，没有就传 null
 * @param uv       本次是否要给「访客」+1（前端按 localStorage 判定后告知）
 */
export async function recordVisit(
	db: D1Database,
	options: {
		client: string;
		path: string;
		postId: string | null;
		uv: boolean;
	},
): Promise<{ counted: boolean }> {
	const { client, path, postId, uv } = options;
	const today = dayString();

	const stmts = [
		// 人次：不做任何去重，只受路由层的 2 秒防抖保护
		bumpStatement(db, HITS, ""),
		bumpStatement(db, HITS, today),
	];

	const fresh = await claimVisit(db, client, path);
	if (fresh) {
		stmts.push(bumpStatement(db, SITE, ""), bumpStatement(db, SITE, today));
		if (postId) {
			stmts.push(
				db
					.prepare(
						`INSERT INTO stats_post_view (post_id, value, updated_at)
						 VALUES (?1, 1, datetime('now'))
						 ON CONFLICT(post_id) DO UPDATE SET
						   value = value + 1,
						   updated_at = datetime('now')`,
					)
					.bind(postId),
			);
		}
	}
	if (uv) {
		// uv 由前端按 localStorage 判定，但服务端不能盲信：同一个客户端在很短时间里
		// 连发几次（重复渲染、脚本调用）不该各算一个访客。这里再兜一层 5 分钟窗口。
		const uvFresh = await claimUv(db, client);
		if (uvFresh) {
			stmts.push(
				bumpStatement(db, VISITS, ""),
				bumpStatement(db, VISITS, today),
			);
		}
	}

	// batch 是一个事务：要么全成要么全不成，不会出现「浏览量加了、当日没加」
	await db.batch(stmts);

	// 顺手清理过期去重记录，别让它无限长。
	// 每次访问都清一次是白写 D1 —— 改成 5% 概率触发，200 次访问清一次足够。
	// 失败也无所谓，下次再来。
	if (Math.random() < 0.05) {
		try {
			await db
				.prepare("DELETE FROM stats_seen WHERE last_at < ?1")
				.bind(Date.now() - SEEN_TTL_SECONDS * 1000)
				.run();
		} catch {
			/* 清理失败不影响这次计数 */
		}
	}

	return { counted: fresh };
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
	const today = dayString();
	const dates = weekDates();
	const trendDates: string[] = [];
	for (let i = options.trendDays - 1; i >= 0; i--)
		trendDates.push(dayString(-i));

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
