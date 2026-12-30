import { Hono } from "hono";
import { statsConfig } from "@/config/statsConfig";
import { sha256Hex } from "../lib/crypto";
import { readRepoPosts } from "../lib/post-index";
import { consumeRate } from "../lib/ratelimit";
import { clientKey } from "../lib/stats-store";
import { requireRole } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const insights: Hono<AppEnv> = new Hono<AppEnv>();
const day = 86400000;
const timeKey = (t: number) =>
	new Date(t + 8 * 3600000).toISOString().slice(0, 10);
const date = (s: string) => {
	if (!/^\d{4}-\d\d-\d\d$/.test(s)) return Number.NaN;
	const value = Date.parse(`${s}T00:00:00+08:00`);
	return Number.isFinite(value) && timeKey(value) === s ? value : Number.NaN;
};
const publicPosts = async (assets: AssetsFetcher) =>
	(await readRepoPosts(assets)).filter(
		(p) => !p.locked && (!p.visibility || p.visibility === "public"),
	);
insights.post("/event", sameOriginGuard, requireJsonBody, async (c) => {
	if (
		!statsConfig.enable ||
		c.req.header("DNT") === "1" ||
		c.req.header("Sec-GPC") === "1"
	)
		return c.body(null, 204);
	const { slug, token, type, source } =
		(await c.req.json().catch(() => null)) ?? {};
	if (
		typeof slug !== "string" ||
		!slug ||
		slug.length > 512 ||
		typeof token !== "string" ||
		!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token) ||
		(type !== "start" && type !== "finish")
	)
		return c.json({ error: "invalid_event" }, 400);
	const db = c.env.DB;
	const now = Date.now();
	const today = timeKey(now);
	// Rate limits are independent of the analytics tables, scoped to this day.
	const subject = await sha256Hex(
		[c.env.AUTH_PEPPER, today, "insights", clientKey(c)].join("/"),
	);
	if (
		!(
			await consumeRate(db, "insights", subject, 90, 60, Math.floor(now / 1000))
		).allowed
	)
		return c.json({ error: "slow_down" }, 429);
	if (!(await publicPosts(c.env.ASSETS)).some((post) => post.slug === slug))
		return c.body(null, 204);
	if (type === "finish") {
		await db
			.prepare(
				"UPDATE insight_open SET finished=1 WHERE token=?1 AND slug=?2 AND finished=0 AND opened BETWEEN ?3 AND ?4",
			)
			.bind(token, slug, now - day, now - 10000)
			.run();
	} else {
		const raw = (c.req.raw as Request & { cf?: { country?: string } }).cf
			?.country;
		const country =
			typeof raw === "string" && /^[A-Z]{2}$/.test(raw) && raw !== "XX"
				? raw
				: "other";
		const origin = ["internal", "search", "referral", "direct"].includes(source)
			? source
			: "direct";
		const count = (dimension: string, label: string) =>
			db
				.prepare(`INSERT INTO insight_counts(day,dimension,label) SELECT ?1,?2,?3
       WHERE NOT EXISTS (SELECT 1 FROM insight_open WHERE token=?4)
       ON CONFLICT(day,dimension,label) DO UPDATE SET n=n+1`)
				.bind(today, dimension, label, token);
		await db.batch([
			db.prepare("DELETE FROM insight_open WHERE opened<?1").bind(now - day),
			count("source", origin),
			count("country", country),
			db
				.prepare(
					"INSERT OR IGNORE INTO insight_open(token,slug,day,opened) VALUES(?1,?2,?3,?4)",
				)
				.bind(token, slug, today, now),
		]);
	}
	return c.body(null, 204);
});
type Day = { day: string; starts: number; finishes: number };
type Rank = { slug: string; starts: number; finishes: number };
type Group = { dimension: "source" | "country"; label: string; n: number };
insights.get("/", requireRole("admin"), async (c) => {
	const now = Date.now();
	const from = c.req.query("from") ?? timeKey(now - 29 * day);
	const to = c.req.query("to") ?? timeKey(now);
	const start = date(from);
	const end = date(to);
	if (
		!Number.isFinite(start) ||
		!Number.isFinite(end) ||
		start > end ||
		end > now ||
		end - start >= 366 * day
	)
		return c.json(
			{ error: "invalid_range", message: "请选择截至今天的 1 至 366 天。" },
			400,
		);
	const query = <T>(sql: string) =>
		c.env.DB.prepare(sql)
			.bind(from, to)
			.all<T>()
			.then((r) => r.results ?? []);
	const [values, ranking, groups, posts] = await Promise.all([
		query<Day>(
			"SELECT day,sum(starts) starts,sum(finishes) finishes FROM insight_posts WHERE day BETWEEN ?1 AND ?2 GROUP BY day",
		),
		query<Rank>(
			"SELECT slug,sum(starts) starts,sum(finishes) finishes FROM insight_posts WHERE day BETWEEN ?1 AND ?2 GROUP BY slug ORDER BY starts DESC,finishes DESC,slug",
		),
		query<Group>(
			"SELECT dimension,label,sum(n) n FROM insight_counts WHERE day BETWEEN ?1 AND ?2 GROUP BY dimension,label ORDER BY n DESC,label",
		),
		publicPosts(c.env.ASSETS),
	]);
	const names = new Map(posts.map((p) => [p.slug, p.title]));
	const index = new Map(values.map((it) => [it.day, it]));
	const trend = Array.from({ length: 1 + (end - start) / day }, (_, i) => {
		const key = timeKey(start + i * day);
		return index.get(key) ?? { day: key, starts: 0, finishes: 0 };
	});
	const countries = groups.filter((r) => r.dimension === "country");
	const regions = countries.filter(
		(row) => row.n >= 3 && row.label !== "other",
	);
	const other = countries
		.filter((row) => row.n < 3 || row.label === "other")
		.reduce((n, row) => n + row.n, 0);
	if (other) regions.push({ dimension: "country", label: "other", n: other });
	return c.json({
		from,
		to,
		trend,
		regions,
		sources: groups.filter((r) => r.dimension === "source"),
		top: ranking
			.filter((r) => names.has(r.slug))
			.slice(0, 20)
			.map((r) => ({ ...r, title: names.get(r.slug) })),
	});
});
