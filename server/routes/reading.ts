import { Hono } from "hono";
import {
	cleanReadingValue,
	isKind,
	type Kind,
	type ReaderRow,
	validId,
} from "../../src/lib/reader-model";
import { readRepoPostsFor } from "../lib/post-index";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const reading: Hono<AppEnv> = new Hono<AppEnv>();
reading.use("*", requireAuth, sameOriginGuard);
type StateRow = {
	kind: Kind;
	entry: string;
	value_json: string | null;
	version: number;
	updated: number;
	mutation: string;
};
function unpack(row: StateRow): ReaderRow {
	return {
		kind: row.kind,
		entry: row.entry,
		value: row.value_json ? JSON.parse(row.value_json) : null,
		version: row.version,
		updated: row.updated,
	};
}
reading.get("/", async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const available = await readRepoPostsFor(c.env.ASSETS, user, c.env.DB);
	const posts = available
		.filter((p) => !p.locked)
		.map((p) => ({
			slug: p.slug,
			title: p.title,
			published: p.published,
			restricted: !!p.visibility && p.visibility !== "public",
		}));
	const visible = new Set(posts.map((p) => p.slug));
	const rows = await c.env.DB.prepare(
		"SELECT * FROM reading_state WHERE uid=?1 ORDER BY updated DESC",
	)
		.bind(user.uid)
		.all<StateRow>();
	const records = (rows.results ?? [])
		.filter(
			(row) =>
				row.kind === "preferences" ||
				row.kind === "list" ||
				visible.has(row.entry),
		)
		.map(unpack);
	return c.json({ uid: user.uid, records, posts });
});

reading.put("/", requireJsonBody, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const data = await c.req.json().catch(() => null);
	const { kind, entry, base, uid, mutation } = data ?? {};
	if (uid !== user.uid)
		return c.json({ error: "account_changed", message: "账号已变更" }, 403);
	const bad = { error: "invalid", message: "阅读记录格式有误" };
	if (
		!isKind(kind) ||
		typeof entry !== "string" ||
		!entry ||
		entry.length > 400 ||
		!validId(mutation) ||
		!Number.isSafeInteger(base) ||
		base < 0
	)
		return c.json(bad, 400);
	if (
		(kind === "preferences" && entry !== "default") ||
		(kind === "list" && !validId(entry))
	)
		return c.json(bad, 400);
	const value = cleanReadingValue(kind, data.value);
	if (value === undefined) return c.json(bad, 400);
	const db = c.env.DB;
	if (kind === "progress" || kind === "shelf") {
		const available = await readRepoPostsFor(c.env.ASSETS, user, db);
		if (!available.some((p) => !p.locked && p.slug === entry))
			return c.json({ error: "not_found" }, 404);
	}
	const now = Date.now();
	const json = value === null ? null : JSON.stringify(value);
	// Initial writes require base 0. Updates, tombstones and retries share one compare-and-swap.
	const row = await db
		.prepare(`INSERT INTO reading_state(uid,kind,entry,value_json,version,updated,mutation)
    SELECT ?1,?2,?3,?4,1,?5,?6 WHERE ?7=0 OR EXISTS(
      SELECT 1 FROM reading_state WHERE uid=?1 AND kind=?2 AND entry=?3 AND version=?7)
    ON CONFLICT(uid,kind,entry) DO UPDATE SET value_json=?4,version=version+1,updated=?5,mutation=?6
    WHERE version=?7 AND mutation<>?6 RETURNING *`)
		.bind(uid, kind, entry, json, now, mutation, base)
		.first<StateRow>();
	if (!row) {
		const existing = await db
			.prepare(
				"SELECT * FROM reading_state WHERE uid=?1 AND kind=?2 AND entry=?3",
			)
			.bind(uid, kind, entry)
			.first<StateRow>();
		const current = existing ? unpack(existing) : null;
		if (existing && existing.value_json === json)
			return c.json({ row: current });
		return c.json({ error: "conflict", current }, 409);
	}
	if (kind === "progress" && value && "ratio" in value) {
		const day = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
		await db
			.prepare(`INSERT INTO reading_days(uid,day,slug,furthest) VALUES(?1,?2,?3,?4)
    ON CONFLICT(uid,day,slug) DO UPDATE SET furthest=max(furthest,excluded.furthest)`)
			.bind(uid, day, entry, value.ratio)
			.run();
	} else if (kind === "progress" && value === null) {
		await db
			.prepare(
				"DELETE FROM reading_days WHERE uid=?1 AND slug=?2 AND EXISTS(SELECT 1 FROM reading_state WHERE uid=?1 AND kind='progress' AND entry=?2 AND version=?3 AND value_json IS NULL)",
			)
			.bind(uid, entry, row.version)
			.run();
	}
	return c.json({ row: unpack(row) });
});
