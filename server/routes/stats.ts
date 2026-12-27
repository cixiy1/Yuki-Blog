/**
 * 站内访问统计接口。
 *
 *   POST /api/stats/hit      记一次访问（前端在页面加载后调用）
 *   GET  /api/stats          整页数字（概览 + 本周 + 趋势 + 各篇阅读量），一次请求取完
 *   GET  /api/stats/posts    只取若干篇的阅读量（文章页角标）
 *
 * 设计要点：
 * - 读取接口带短缓存（60 秒），统计数字本身就是分钟级精度，没必要每次都打 D1。
 * - 写入接口按 (IP+UA, path) 去重，30 分钟内重复打开只记一次浏览量；
 *   人次不清零，这是「人次」这个口径存在的意义。
 */
import { Hono } from "hono";
import { statsConfig } from "@/config/statsConfig";
import {
	clientKey,
	readOverview,
	readPostValues,
	recordVisit,
} from "../lib/stats-store";
import type { AppEnv } from "../types";

export const stats: Hono<AppEnv> = new Hono<AppEnv>();

/** 只允许站内路径：防止被当成任意 key 的写入入口 */
function normalizePath(raw: string): string | null {
	if (!raw) return null;
	let p = raw;
	try {
		// 允许传完整 URL，取其中的 pathname
		if (/^https?:\/\//i.test(p)) p = new URL(p).pathname;
	} catch {
		return null;
	}
	if (!p.startsWith("/")) p = `/${p}`;
	p = p.split("?")[0].split("#")[0];
	if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
	p = p.toLowerCase();
	if (p.length > 200) return null;
	return p || "/";
}

/** 登录页、后台等不该计入统计的路径 */
function isExcluded(path: string): boolean {
	const list = statsConfig.excludePaths ?? [];
	return list.some((prefix) => path.startsWith(String(prefix).toLowerCase()));
}

/**
 * 记一次访问。
 *
 * 前端传 { path, postId, uv, firstVisit }，firstVisit 对应累计访客。
 *   uv 为 true 表示前端判断「这个浏览器今天还没被计过访客」——去重的判定在
 *   浏览器的 localStorage 里，服务端看不到；这里只负责按它说的写。
 */
stats.post("/hit", async (c) => {
	if (!statsConfig.enable)
		return c.json({ ok: false, reason: "disabled" }, 200);

	const body = (await c.req.json().catch(() => null)) as {
		path?: string;
		postId?: string;
		uv?: boolean;
		firstVisit?: boolean;
	} | null;
	if (!body) return c.json({ error: "bad_request" }, 400);

	const path = normalizePath(String(body.path ?? ""));
	if (!path) return c.json({ error: "bad_request" }, 400);
	if (isExcluded(path)) return c.json({ ok: false, reason: "excluded" }, 200);

	const postId =
		typeof body.postId === "string" && /^[a-z0-9]{4,32}$/i.test(body.postId)
			? body.postId
			: null;

	try {
		const result = await recordVisit(c.env.DB, {
			client: clientKey(c),
			path,
			postId,
			uv: body.uv === true,
			// 旧版页面只有 uv，更新前沿用原有口径。
			firstVisit: (body.firstVisit ?? body.uv) === true,
		});
		return c.json({ ok: true, ...result }, 200, {
			"Cache-Control": "no-store",
		});
	} catch (error) {
		// 统计写失败绝不能影响页面：前端本来就不等这个结果
		console.error("[stats] record failed", error);
		return c.json({ ok: false, reason: "write_failed" }, 200);
	}
});

/** 整页数字。缓存 60 秒，CF 边缘会挡住绝大多数重复请求 */
stats.get("/", async (c) => {
	if (!statsConfig.enable) {
		return c.json({ enabled: false }, 200, {
			"Cache-Control": "public, max-age=60",
		});
	}

	const trendDays = Math.min(
		90,
		Math.max(1, statsConfig.page?.trendDays ?? 30),
	);
	const data = await readOverview(c.env.DB, { trendDays });

	return c.json(
		{ enabled: true, generatedAt: new Date().toISOString(), ...data },
		200,
		{ "Cache-Control": "public, max-age=60" },
	);
});

/** 若干篇文章的阅读量，给文章页角标用 */
stats.get("/posts", async (c) => {
	const raw = c.req.query("ids") ?? "";
	const ids = raw
		.split(",")
		.map((s) => s.trim())
		.filter((s) => /^[a-z0-9]{4,32}$/i.test(s))
		.slice(0, 60);
	if (ids.length === 0) return c.json({ posts: [] }, 200);

	const posts = await readPostValues(c.env.DB, ids);
	return c.json({ posts }, 200, { "Cache-Control": "public, max-age=60" });
});
