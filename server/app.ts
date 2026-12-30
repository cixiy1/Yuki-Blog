import { Hono } from "hono";
import { currentCorpus } from "./lib/published";
import { loadSession } from "./middleware/auth";
import { noStore } from "./middleware/guard";
import { admin } from "./routes/admin";
import { annotations } from "./routes/annotations";
import { annual } from "./routes/annual";
import { auth } from "./routes/auth";
import { collab } from "./routes/collab";
import { comments, commentsAdmin } from "./routes/comments";
import { editorial } from "./routes/editorial";
import { health } from "./routes/health";
import { insights } from "./routes/insights";
import { library } from "./routes/library";
import { me } from "./routes/me";
import { media } from "./routes/media";
import { orgs } from "./routes/orgs";
import { pages } from "./routes/pages";
import { reading } from "./routes/reading";
import { seriesAdmin } from "./routes/series";
import { siteConfig } from "./routes/site-config";
import { stats } from "./routes/stats";
import { subscriptions } from "./routes/subscriptions";
import { timeline } from "./routes/timeline";
import { uploads } from "./routes/uploads";
import { versions } from "./routes/versions";
import { widgets } from "./routes/widgets";
import type { AppEnv } from "./types";

export const app: Hono<AppEnv> = new Hono<AppEnv>();

// 认证相关响应一律不缓存；顺带让所有 API 都不被中间缓存
app.use("/api/*", noStore);
app.use("/api/*", loadSession);

app.get("/api/passages.json", async (c) => {
	try {
		const body = JSON.stringify(await currentCorpus(c.env.ASSETS));
		const digest = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(body),
		);
		const etag = `"${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}"`;
		c.header("ETag", etag);
		if (c.req.header("If-None-Match") === etag) return c.body(null, 304);
		return c.body(body, 200, {
			"Content-Type": "application/json; charset=utf-8",
		});
	} catch {
		return c.json({ error: "passages_unavailable" }, 503);
	}
});
app.route("/api", health);
app.route("/api/auth", auth);
// 访问统计：自建计数，替代限流严重的第三方服务
app.route("/api/stats", stats);
app.route("/api/me", me);
app.route("/api/year", annual);
app.route("/api/me/subscriptions", subscriptions);
app.route("/api/annotations", annotations);
app.route("/api/me/timeline", timeline);
app.route("/api/insights", insights);
app.route("/api/me/reading", reading);
app.route("/api/me/library", library);
app.route("/api/me/versions", versions);
app.route("/api/me/components", widgets);
app.route("/api/collab", collab);
app.route("/api/orgs", orgs);
app.route("/api/admin", seriesAdmin);
app.route("/", pages);
app.route("/api/media", media);
app.route("/api/comments", comments);
// 站点配置：公开的热字段 + 管理端草稿/发布/密钥，路径自己带 /admin 前缀
app.route("/api", siteConfig);
app.route("/api/admin", admin);
app.route("/api/admin", editorial);
// 评论审核与开关：单独挂一次，权限守卫写在各自的 router 内部
app.route("/api/admin", commentsAdmin);
// 上传目录的兜底：构建没跑完时回源 GitHub raw（wrangler.jsonc 里 run_worker_first）
app.route("/", uploads);

// API 未命中返回 JSON，不要落成 HTML 404。
app.notFound((c) => {
	const { path } = c.req;
	if (path === "/api" || path.startsWith("/api/")) {
		return c.json({ error: "not_found", path }, 404);
	}
	return c.env.ASSETS.fetch(c.req.raw);
});

app.onError((error, c) => {
	console.error("[worker] unhandled error", error);
	return c.json({ error: "internal_error" }, 500);
});
