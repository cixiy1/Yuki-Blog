import { Hono } from "hono";
import {
	type ManualEntry,
	manualKinds,
	safeHref,
	validDay,
} from "../../src/lib/timeline";
import { requireRole } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const timeline: Hono<AppEnv> = new Hono<AppEnv>();
timeline.use("*", sameOriginGuard);
timeline.get("/", async (c) => {
	const user = c.get("user");
	const uid =
		user?.role === "admin" && user.status === "active" ? user.uid : null;
	const rows =
		await c.env.DB.prepare(`SELECT t.id,t.day AS date,t.title,t.kind,t.note,t.href,t.visible,t.version,t.uid=?1 AS own
 FROM timeline_entries t JOIN users u ON t.uid=u.uid
 WHERE u.status='active' AND u.role='admin' AND (t.visible=1 OR t.uid=?1)
 ORDER BY t.day DESC,t.id DESC`)
			.bind(uid)
			.all<ManualEntry>();
	const entries = (rows.results ?? []).map((row) => ({
		...row,
		own: !!row.own,
		visible: !!row.visible,
	}));
	return c.json({ uid, entries });
});
timeline.put("/", requireRole("admin"), requireJsonBody, async (c) => {
	const user = c.get("user");
	const {
		uid,
		id,
		version,
		title,
		kind,
		date,
		note = "",
		href = "",
		visible = false,
	} = (await c.req.json().catch(() => null)) ?? {};
	if (!user || uid !== user.uid)
		return c.json({ error: "account_changed" }, 403);
	if (
		!validDay(date) ||
		!manualKinds.includes(kind) ||
		typeof title !== "string" ||
		!title.trim() ||
		title.length > 110 ||
		typeof note !== "string" ||
		note.length > 400 ||
		typeof visible !== "boolean" ||
		typeof href !== "string" ||
		href.length > 500 ||
		!safeHref(href) ||
		!Number.isSafeInteger(id) ||
		id < 0 ||
		!Number.isSafeInteger(version) ||
		version < 0 ||
		!id !== !version
	)
		return c.json({ error: "invalid" }, 400);
	const values = [
		uid,
		date,
		kind,
		title.trim(),
		note.trim(),
		href.trim(),
		Number(visible),
	];
	const db = c.env.DB;
	const stmt = id
		? db
				.prepare(`UPDATE timeline_entries SET day=?2,kind=?3,title=?4,note=?5,href=?6,visible=?7,version=version+1
 WHERE uid=?1 AND id=?8 AND version=?9 RETURNING id,version`)
				.bind(...values, id, version)
		: db
				.prepare(`INSERT INTO timeline_entries(uid,day,kind,title,note,href,visible)
 VALUES(?1,?2,?3,?4,?5,?6,?7) RETURNING id,version`)
				.bind(...values);
	const row = await stmt.first();
	return row ? c.json(row) : c.json({ error: "conflict" }, 409);
});
timeline.delete("/", requireRole("admin"), requireJsonBody, async (c) => {
	const { uid, id, version } = (await c.req.json().catch(() => null)) ?? {};
	if (uid !== c.get("user")?.uid)
		return c.json({ error: "account_changed" }, 403);
	if (!Number.isSafeInteger(id) || !Number.isSafeInteger(version))
		return c.json({ error: "invalid" }, 400);
	const row = await c.env.DB.prepare(
		"DELETE FROM timeline_entries WHERE uid=?1 AND id=?2 AND version=?3 RETURNING id",
	)
		.bind(uid, id, version)
		.first();
	return row ? c.json(row) : c.json({ error: "conflict" }, 409);
});
