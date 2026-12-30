import { Hono } from "hono";
import {
	kinds,
	type Source,
	type SubscriptionChoice,
	type SubscriptionPage,
	sourceId,
	sourcesFor,
} from "../../src/lib/subscriptions";
import type { RepoPost } from "../lib/post-index";
import { currentPublicPosts } from "../lib/published";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const subscriptions: Hono<AppEnv> = new Hono<AppEnv>();
subscriptions.use("*", requireAuth, sameOriginGuard);

async function feed(
	db: D1Database,
	posts: RepoPost[],
	uid: number,
): Promise<SubscriptionPage> {
	const [rules, receipts] = await Promise.all([
		db
			.prepare("SELECT kind,label,baseline FROM subscriptions WHERE uid=?")
			.bind(uid)
			.all<Source & { baseline: string }>(),
		db
			.prepare("SELECT slug FROM subscription_reads WHERE uid=?")
			.bind(uid)
			.all<{ slug: string }>(),
	]);
	const known = new Map<string, Set<string>>();
	const choices = new Map<string, SubscriptionChoice>();
	const read = new Set((receipts.results ?? []).map((r) => r.slug));
	for (const { kind, label, baseline } of rules.results ?? []) {
		const key = sourceId({ kind, label });
		known.set(key, new Set(JSON.parse(baseline)));
		choices.set(key, { kind, label, count: 0, active: true });
	}
	const matches: SubscriptionPage["matches"] = [];
	const seen = new Set<string>();
	for (const post of posts) {
		if (seen.has(post.slug)) continue;
		seen.add(post.slug);
		const sources = sourcesFor(post).filter((s) => {
			const key = sourceId(s);
			const choice = choices.get(key) ?? { ...s, count: 0, active: false };
			choice.count++;
			choices.set(key, choice);
			return choice.active;
		});
		if (!sources.length) continue;
		const update = sources.some((s) => !known.get(sourceId(s))?.has(post.slug));
		matches.push({
			slug: post.slug,
			title: post.title,
			author: post.byline || post.author,
			day: new Date(post.published).toISOString().slice(0, 10),
			sources,
			update,
			unread: update && !read.has(post.slug),
		});
	}
	return {
		uid,
		choices: [...choices.values()],
		matches,
		unread: matches.filter((m) => m.unread).length,
	};
}

subscriptions.get("/", async (c) => {
	const uid = c.get("user")?.uid;
	if (!uid) return c.json({ error: "unauthorized" }, 401);
	const data = await feed(
		c.env.DB,
		await currentPublicPosts(c.env.ASSETS),
		uid,
	);
	return c.req.query("count") === "1"
		? c.json({ uid, unread: data.unread })
		: c.json(data);
});
subscriptions.on(
	["PUT", "DELETE", "PATCH"],
	"/",
	requireJsonBody,
	async (c) => {
		const { uid, kind, label, slugs } =
			(await c.req.json().catch(() => null)) ?? {};
		if (!uid || uid !== c.get("user")?.uid)
			return c.json({ error: "account_changed" }, 403);
		const db = c.env.DB;
		const posts = await currentPublicPosts(c.env.ASSETS);
		if (c.req.method === "PATCH") {
			if (
				!Array.isArray(slugs) ||
				!slugs.length ||
				slugs.length > 200 ||
				slugs.some((s) => typeof s !== "string")
			)
				return c.json({ error: "invalid" }, 400);
			const data = await feed(db, posts, uid);
			const allowed = new Set(
				data.matches.filter((m) => m.update).map((m) => m.slug),
			);
			if (slugs.some((slug) => !allowed.has(slug)))
				return c.json({ error: "conflict" }, 409);
			await db
				.prepare(
					"INSERT OR IGNORE INTO subscription_reads(uid,slug) SELECT ?1,value FROM json_each(?2)",
				)
				.bind(uid, JSON.stringify(slugs))
				.run();
		} else {
			if (
				typeof kind !== "string" ||
				!Object.hasOwn(kinds, kind) ||
				typeof label !== "string" ||
				!label ||
				label.length > 200
			)
				return c.json({ error: "invalid" }, 400);
			if (c.req.method === "PUT") {
				if (
					!posts.some((p) =>
						sourcesFor(p).some((s) => s.kind === kind && s.label === label),
					)
				)
					return c.json({ error: "unavailable" }, 404);
				await db
					.prepare(
						"INSERT OR IGNORE INTO subscriptions(uid,kind,label,baseline) VALUES(?,?,?,?)",
					)
					.bind(uid, kind, label, JSON.stringify(posts.map((p) => p.slug)))
					.run();
			} else {
				await db
					.prepare(
						"DELETE FROM subscriptions WHERE uid=? AND kind=? AND label=?",
					)
					.bind(uid, kind, label)
					.run();
			}
		}
		return c.json(await feed(db, posts, uid));
	},
);
