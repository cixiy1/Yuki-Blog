import { Hono } from "hono";
import {
	checkWidget,
	type Widget,
	widgetImport,
	widgetPath,
	widgetSource,
} from "../../src/lib/widget-document";
import { writeAudit } from "../lib/audit";
import { commitText } from "../lib/github-contents";
import { readSecret } from "../lib/site-config";
import { requireAuth, requireRole } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

interface Row {
	id: number;
	uid: number;
	name: string;
	source: string;
	published_source: string | null;
	sha: string | null;
	state: string;
	revision: number;
	note: string;
	updated_at: string;
}
const stale = { error: "stale", message: "状态已变化，请保留修改后重新载入" };
const fields =
	"id,uid,name,source,published_source,sha,state,revision,note,updated_at";
export const widgets: Hono<AppEnv> = new Hono<AppEnv>();

widgets.get("/", requireAuth, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const result = await c.env.DB.prepare(
		`SELECT ${fields} FROM user_widgets WHERE uid=?1 OR (?2=1 AND state='pending') ORDER BY updated_at DESC LIMIT 200`,
	)
		.bind(user.uid, Number(user.role === "admin"))
		.all<Row>();
	return c.json({
		items: (result.results ?? []).map((row) => ({
			...row,
			source: JSON.parse(row.source),
			published_source: row.published_source
				? JSON.parse(row.published_source)
				: null,
		})),
	});
});

widgets.post("/", requireAuth, sameOriginGuard, requireJsonBody, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const body = await c.req.json().catch(() => null);
	let widget: Widget;
	try {
		widget = checkWidget(user.uid, body?.source);
	} catch (e) {
		return c.json(
			{
				error: "invalid",
				message: e instanceof Error ? e.message : "组件格式错误",
			},
			400,
		);
	}
	const state = body.submit === true ? "pending" : "draft";
	const text = JSON.stringify(widget);
	const row = body.id
		? await c.env.DB.prepare(`UPDATE user_widgets SET source=?1,state=?2,revision=revision+1,
		note='',updated_at=datetime('now') WHERE id=?3 AND uid=?4 AND name=?5 AND revision=?6 AND state<>'publishing' RETURNING id`)
				.bind(
					text,
					state,
					body.id,
					user.uid,
					widget.name,
					body.revision ?? null,
				)
				.first<{ id: number }>()
		: await c.env.DB.prepare(`INSERT INTO user_widgets(uid,name,source,state) VALUES(?1,?2,?3,?4)
			ON CONFLICT(uid,name) DO NOTHING RETURNING id`)
				.bind(user.uid, widget.name, text, state)
				.first<{ id: number }>();
	if (!row) return c.json(stale, 409);
	await writeAudit(c.env.DB, {
		actorUid: user.uid,
		action: "widget.save",
		target: widgetPath(user.uid, widget.name),
		detail: { status: state },
	});
	return c.json({ id: row.id, state });
});

widgets.delete(
	"/:id",
	requireAuth,
	sameOriginGuard,
	requireJsonBody,
	async (c) => {
		const user = c.get("user");
		if (!user) return c.json({ error: "unauthorized" }, 401);
		const body = await c.req.json().catch(() => null);
		const row =
			await c.env.DB.prepare(`UPDATE user_widgets SET state='archived',revision=revision+1,updated_at=datetime('now')
		WHERE id=?1 AND uid=?2 AND revision=?3 AND state<>'publishing' RETURNING name`)
				.bind(Number(c.req.param("id")), user.uid, body?.revision ?? null)
				.first<{ name: string }>();
		if (!row) return c.json(stale, 409);
		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "widget.archive",
			target: widgetPath(user.uid, row.name),
		});
		return c.json({ ok: true });
	},
);

/** 引用的每个子组件都须已发布。避免组合路径循环和大量重复渲染。 */
function checkGraph(uid: number, root: Widget, items: Row[]) {
	const allowed = new Map(
		items.map((item) => [item.name, item.published_source]),
	);
	let count = 0;
	function visit(row: Widget, ancestors: string[]) {
		if (++count > 25 || ancestors.length >= 8)
			throw new Error("嵌套最多 8 层，最多渲染 25 个组件");
		for (const spec of row.imports) {
			const name = widgetImport(uid, row.name, spec);
			if (ancestors.includes(name)) throw new Error("组件不能循环引用");
			const dependency = allowed.get(name);
			if (!dependency) throw new Error(`请先发布 ${name}`);
			visit(checkWidget(uid, JSON.parse(dependency)), [...ancestors, row.name]);
		}
	}
	visit(root, []);
}

widgets.post(
	"/:id/review",
	requireRole("admin"),
	sameOriginGuard,
	requireJsonBody,
	async (c) => {
		const db = c.env.DB;
		const user = c.get("user");
		const body = await c.req.json().catch(() => null);
		if (
			!user ||
			typeof body?.approve !== "boolean" ||
			!Number.isInteger(body.revision)
		)
			return c.json({ error: "invalid" }, 400);
		const id = Number(c.req.param("id"));
		const row = await db
			.prepare(
				`SELECT ${fields} FROM user_widgets WHERE id=?1 AND state='pending' AND revision=?2`,
			)
			.bind(id, body.revision)
			.first<Row>();
		if (!row) return c.json(stale, 409);
		const widget = checkWidget(row.uid, JSON.parse(row.source));
		const path = widgetPath(row.uid, row.name);
		const note =
			typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
		let commit = "";
		if (body.approve) {
			const key = await readSecret(
				db,
				c.env.PASSWORD_ENC_KEY ?? "",
				"github_token",
			);
			if (!key)
				return c.json(
					{ error: "unconfigured", message: "请先在站点设置里配置仓库令牌" },
					412,
				);
			const locked = await db
				.prepare(`UPDATE user_widgets SET state='publishing',updated_at=datetime('now') WHERE id=?1 AND state='pending' AND revision=?2
			AND NOT EXISTS(SELECT 1 FROM user_widgets WHERE uid=?3 AND state='publishing') RETURNING id`)
				.bind(id, row.revision, row.uid)
				.first();
			if (!locked) return c.json(stale, 409);
			try {
				const deps = await db
					.prepare(
						"SELECT name,published_source FROM user_widgets WHERE uid=?1 AND published_source IS NOT NULL",
					)
					.bind(row.uid)
					.all<Row>();
				checkGraph(row.uid, widget, deps.results ?? []);
				const result = await commitText({
					token: key,
					path,
					sha: row.sha,
					content: widgetSource(row.uid, widget),
					message: `feat(widget): publish ${row.uid}/${row.name}`,
				});
				if (!result.ok)
					return c.json(
						{ error: "write_failed", message: result.message },
						result.status,
					);
				commit = result.commit;
				await db
					.prepare(`UPDATE user_widgets SET state='published',published_source=source,sha=?1,revision=revision+1,
				updated_at=datetime('now'),note=?2 WHERE id=?3 AND state='publishing'`)
					.bind(result.sha, note, id)
					.run();
			} catch (e) {
				return c.json(
					{
						error: "widget_publish",
						message: e instanceof Error ? e.message : "组件发布失败",
					},
					422,
				);
			} finally {
				if (!commit)
					await db
						.prepare(
							"UPDATE user_widgets SET state='pending' WHERE id=?1 AND state='publishing'",
						)
						.bind(id)
						.run();
			}
		} else {
			const updated = await db
				.prepare(`UPDATE user_widgets SET state='rejected',note=?1,revision=revision+1,updated_at=datetime('now')
			WHERE id=?2 AND state='pending' AND revision=?3 RETURNING id`)
				.bind(note, id, row.revision)
				.first();
			if (!updated) return c.json(stale, 409);
		}
		await writeAudit(db, {
			actorUid: user.uid,
			action: "widget.review",
			target: path,
			detail: { sha: commit, status: body.approve ? "published" : "rejected" },
		});
		return c.json({ ok: true, commit });
	},
);
