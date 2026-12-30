import { Hono } from "hono";
import {
	type Anchor,
	type Annotation,
	anchorFor,
	locate,
	type NotePage,
} from "../../src/lib/annotations";
import { writeAudit } from "../lib/audit";
import { readCommentSettings } from "../lib/comments";
import { currentEdition, type Edition, publishedBy } from "../lib/published";
import { consumeRate } from "../lib/ratelimit";
import type { SessionUser } from "../lib/users";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const annotations: Hono<AppEnv> = new Hono<AppEnv>();
annotations.use("*", sameOriginGuard);
type Row = Anchor &
	Pick<
		Annotation,
		| "slug"
		| "kind"
		| "id"
		| "name"
		| "body"
		| "suggestion"
		| "status"
		| "created"
	> & { uid: number };
async function reviewable(
	db: D1Database,
	edition: Edition,
	user: SessionUser | null,
) {
	if (!user) return new Set<string>();
	if (user.role === "admin")
		return new Set(edition.documents.map((d) => d.slug));
	return publishedBy(db, edition, user.uid);
}
const PAGE = 24;
annotations.get("/", async (c) => {
	const raw = c.get("user");
	const user = raw?.status === "active" ? raw : null;
	const slug = c.req.query("slug") || "";
	const before = Number(c.req.query("before") ?? Number.MAX_SAFE_INTEGER);
	if (!user && !slug) return c.json({ error: "unauthorized" }, 401);
	if (!Number.isSafeInteger(before) || before <= 0)
		return c.json({ error: "invalid" }, 400);
	const db = c.env.DB;
	const [edition, settings] = await Promise.all([
		currentEdition(c.env.ASSETS),
		readCommentSettings(db),
	]);
	const docs = new Map(
		edition.documents
			.filter((d) => d.allowNotes && (!slug || slug === d.slug))
			.map((d) => [d.slug, d]),
	);
	if (slug && !docs.has(slug))
		return c.json({ error: "article_unavailable" }, 404);
	const uid = user?.uid ?? 0;
	const page: NotePage = {
		uid,
		items: [],
		enabled: settings.enabled,
		approval: settings.requireApproval,
		maxLength: settings.maxLength,
		more: false,
	};
	if (!settings.enabled) return c.json(page);
	const manageable = await reviewable(db, edition, user);
	const rows = await db
		.prepare(`SELECT n.*,u.display_name AS name FROM annotations n JOIN users u ON u.uid=n.uid
 WHERE u.status='active' AND n.id<?1 AND n.slug IN (SELECT value FROM json_each(?2))
 AND (n.uid=?3 OR n.slug IN (SELECT value FROM json_each(?4))
 OR (?5=1 AND n.kind='note' AND n.status='accepted'))
 ORDER BY n.id DESC LIMIT ?6`)
		.bind(
			before,
			JSON.stringify([...docs.keys()]),
			uid,
			JSON.stringify([...manageable]),
			Number(!!slug),
			PAGE + 1,
		)
		.all<Row>();
	const items = rows.results ?? [];
	page.more = items.length > PAGE;
	page.items = items.slice(0, PAGE).map((r) => {
		const doc = docs.get(r.slug);
		if (!doc) throw new Error("article_unavailable");
		const own = r.uid === uid;
		const review = manageable.has(r.slug);
		const anchor = locate(doc.blocks, r);
		return {
			id: r.id,
			slug: r.slug,
			title: doc.title,
			name: r.name,
			own,
			review,
			created: r.created,
			kind: r.kind,
			status: r.status,
			anchor,
			quote: anchor || own || review ? r.quote : "",
			body: r.body,
			suggestion: r.kind === "erratum" ? r.suggestion : "",
		};
	});
	return c.json(page);
});

annotations.post("/", requireAuth, requireJsonBody, async (c) => {
	const user = c.get("user");
	const {
		uid,
		slug,
		selection,
		body,
		kind,
		suggestion = "",
	} = (await c.req.json().catch(() => null)) ?? {};
	if (!user || uid !== user.uid)
		return c.json({ error: "account_changed" }, 403);
	const db = c.env.DB;
	const settings = await readCommentSettings(db);
	if (!settings.enabled) return c.json({ error: "comments_disabled" }, 403);
	if (
		typeof slug !== "string" ||
		!["note", "erratum"].includes(kind) ||
		typeof body !== "string" ||
		!body.trim() ||
		[...body].length > settings.maxLength ||
		typeof suggestion !== "string" ||
		[...suggestion].length > settings.maxLength ||
		(kind === "erratum" ? !suggestion.trim() : !!suggestion)
	)
		return c.json({ error: "invalid" }, 400);
	const edition = await currentEdition(c.env.ASSETS);
	const doc = edition.documents.find((d) => d.slug === slug && d.allowNotes);
	if (!doc) return c.json({ error: "article_unavailable" }, 404);
	const anchor = anchorFor(doc.blocks, selection);
	if (!anchor) return c.json({ error: "selection_changed" }, 409);
	const now = Math.floor(Date.now() / 1000);
	const rate = await consumeRate(
		db,
		"annotation-hour",
		String(uid),
		20,
		3600,
		now,
	);
	if (!rate.allowed)
		return c.json({ error: "rate_limited", retryAfter: rate.retryAfter }, 429);
	if (settings.rateSeconds) {
		const gap = await consumeRate(
			db,
			"annotation-gap",
			String(uid),
			1,
			settings.rateSeconds,
			now,
		);
		if (!gap.allowed)
			return c.json({ error: "rate_limited", retryAfter: gap.retryAfter }, 429);
	}
	const status =
		kind === "note" &&
		(!settings.requireApproval ||
			user.role === "admin" ||
			user.role === "reviewer")
			? "accepted"
			: "pending";
	const { passage, quote, position, prefix, suffix } = anchor;
	const row = await db
		.prepare(
			"INSERT INTO annotations(uid,slug,kind,passage,quote,position,prefix,suffix,body,suggestion,status) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
		)
		.bind(
			uid,
			slug,
			kind,
			passage,
			quote,
			position,
			prefix,
			suffix,
			body.trim(),
			suggestion.trim(),
			status,
		)
		.first<{ id: number }>();
	if (!row) return c.json({ error: "save_failed" }, 503);
	await writeAudit(db, {
		actorUid: uid,
		action: "annotation.create",
		target: String(row.id),
		detail: { kind, status },
	});
	return c.json({ id: row.id, status }, 201);
});
annotations.patch("/", requireAuth, requireJsonBody, async (c) => {
	const user = c.get("user");
	const { uid, id, status, previous } =
		(await c.req.json().catch(() => null)) ?? {};
	if (!user || uid !== user.uid)
		return c.json({ error: "account_changed" }, 403);
	if (
		!Number.isSafeInteger(id) ||
		!["accepted", "rejected"].includes(status) ||
		!["accepted", "pending", "rejected"].includes(previous) ||
		status === previous
	)
		return c.json({ error: "invalid" }, 400);
	const db = c.env.DB;
	const edition = await currentEdition(c.env.ASSETS);
	const allowed = await reviewable(db, edition, user);
	const target = await db
		.prepare("SELECT slug,kind FROM annotations WHERE id=?")
		.bind(id)
		.first<{ slug: string; kind: string }>();
	if (
		!target ||
		!allowed.has(target.slug) ||
		!edition.documents.some((d) => d.slug === target.slug && d.allowNotes)
	)
		return c.json({ error: "not_found" }, 404);
	const row = await db
		.prepare(
			`UPDATE annotations SET status=?1,decided_by=?2,decided_at=datetime('now') WHERE id=?3 AND status=?4 AND slug=?5 RETURNING id`,
		)
		.bind(status, uid, id, previous, target.slug)
		.first();
	if (!row) return c.json({ error: "conflict" }, 409);
	await writeAudit(db, {
		actorUid: uid,
		action: "annotation.review",
		target: String(id),
		detail: { kind: target.kind, status },
	});
	return c.json({ id, status });
});
annotations.delete("/", requireAuth, requireJsonBody, async (c) => {
	const { uid, id } = (await c.req.json().catch(() => null)) ?? {};
	if (uid !== c.get("user")?.uid)
		return c.json({ error: "account_changed" }, 403);
	if (!Number.isSafeInteger(id)) return c.json({ error: "invalid" }, 400);
	const row = await c.env.DB.prepare(
		"DELETE FROM annotations WHERE id=?1 AND uid=?2 RETURNING id",
	)
		.bind(id, uid)
		.first();
	if (!row) return c.json({ error: "not_found" }, 404);
	await writeAudit(c.env.DB, {
		actorUid: uid,
		action: "annotation.delete",
		target: String(id),
	});
	return c.json({ id });
});
