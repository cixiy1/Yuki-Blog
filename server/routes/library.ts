import { type Context, Hono } from "hono";
import { writeAudit } from "../lib/audit";
import { decodeBase64 } from "../lib/crypto";
import { sniffImageMime } from "../lib/media-store";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

export const library: Hono<AppEnv> = new Hono<AppEnv>();
library.use("*", requireAuth, sameOriginGuard);

const canRead =
	"(d.owner=?1 OR EXISTS(SELECT 1 FROM library_access a WHERE a.doc_id=d.id AND a.uid=?1))";
const missing = { error: "not_found", message: "文档不存在或授权已收回" };
const stale = {
	error: "stale",
	message: "另一台设备已保存修改。请先复制当前内容，再打开最新版本核对。",
};
const bad = { error: "invalid", message: "请填写标题，正文最多 15 万字" };
const id = (c: Context<AppEnv>) =>
	Number.isSafeInteger(Number(c.req.param("id")))
		? Number(c.req.param("id"))
		: -1;
const uid = (c: Context<AppEnv>) => c.get("user")?.uid ?? -1;
async function payload(c: Context<AppEnv>) {
	const data = await c.req.json().catch(() => null);
	return (data && typeof data === "object" ? data : {}) as Record<
		string,
		unknown
	>;
}
function fields(data: Record<string, unknown>) {
	const { kind, title, body } = data;
	if (
		(kind !== "note" && kind !== "article") ||
		typeof title !== "string" ||
		!title.trim() ||
		title.length > 140 ||
		typeof body !== "string" ||
		body.length > 150000
	)
		return null;
	return { kind, title: title.trim(), body };
}
async function own(c: Context<AppEnv>) {
	return !!(await c.env.DB.prepare(
		"SELECT 1 FROM library_documents WHERE id=?1 AND owner=?2",
	)
		.bind(id(c), uid(c))
		.first());
}
async function log(
	c: Context<AppEnv>,
	action:
		| "library.share"
		| "library.revoke"
		| "library.delete"
		| "library.restore"
		| "library.file",
	detail: Record<string, unknown> = {},
) {
	await writeAudit(c.env.DB, {
		actorUid: uid(c),
		action,
		target: `document:${id(c)}`,
		detail,
	});
}
// Search terms stay out of URLs and access logs. No public index or offline body cache.
library.post("/find", requireJsonBody, async (c) => {
	const { q, page, kind } = await payload(c);
	const search = typeof q === "string" ? q.trim().slice(0, 120) : "";
	const offset =
		Number.isSafeInteger(page) && Number(page) > 0 && Number(page) < 100000
			? Number(page) * 30
			: 0;
	const results =
		await c.env.DB.prepare(`SELECT d.id,d.title,d.kind,d.updated_at,d.owner=?1 mine,d.rev,
   coalesce(u.display_name,u.account) author,
   substr(d.body,max(1,instr(lower(d.body),lower(?2))-22),90) snippet
   FROM library_documents d JOIN users u ON u.uid=d.owner AND u.status='active'
   WHERE ${canRead} AND (?3='' OR d.kind=?3)
     AND (?2='' OR instr(lower(d.title),lower(?2))>0 OR instr(lower(d.body),lower(?2))>0)
   ORDER BY d.updated_at DESC,d.id DESC LIMIT 31 OFFSET ?4`)
			.bind(
				uid(c),
				search,
				kind === "note" || kind === "article" ? kind : "",
				offset,
			)
			.all();
	const rows = results.results ?? [];
	return c.json({ items: rows.slice(0, 30), more: rows.length > 30 });
});
library.post("/", requireJsonBody, async (c) => {
	const item = fields(await payload(c));
	if (!item) return c.json(bad, 400);
	const doc = await c.env.DB.prepare(
		"INSERT INTO library_documents(owner,kind,title,body) VALUES(?1,?2,?3,?4) RETURNING id,rev",
	)
		.bind(uid(c), item.kind, item.title, item.body)
		.first();
	return c.json(doc, 201);
});
library.get("/:id/access", async (c) => {
	const row = await c.env.DB.prepare(
		`SELECT d.rev FROM library_documents d JOIN users u ON u.uid=d.owner AND u.status='active' WHERE ${canRead} AND d.id=?2`,
	)
		.bind(uid(c), id(c))
		.first();
	return row ? c.json(row) : c.json(missing, 404);
});
library.get("/:id", async (c) => {
	const doc = await c.env.DB.prepare(
		`SELECT d.id,d.owner=?1 mine,d.kind,d.title,d.body,d.rev,d.updated_at FROM library_documents d JOIN users u ON u.uid=d.owner AND u.status='active' WHERE ${canRead} AND d.id=?2`,
	)
		.bind(uid(c), id(c))
		.first<{ mine: number }>();
	if (!doc) return c.json(missing, 404);
	const files = await c.env.DB.prepare(
		`SELECT f.id,f.name,f.mime,f.bytes FROM library_files f JOIN library_documents d ON d.id=f.doc_id WHERE ${canRead} AND d.id=?2 ORDER BY f.id`,
	)
		.bind(uid(c), id(c))
		.all();
	const readers = doc.mine
		? (
				await c.env.DB.prepare(
					"SELECT u.account,u.display_name,u.uid FROM library_access a JOIN users u ON a.uid=u.uid WHERE a.doc_id=?1 ORDER BY u.account",
				)
					.bind(id(c))
					.all()
			).results
		: [];
	return c.json({ ...doc, files: files.results ?? [], readers: readers ?? [] });
});
async function save(
	c: Context<AppEnv>,
	item: NonNullable<ReturnType<typeof fields>>,
	base: unknown,
	restore: number | null = null,
) {
	if (!Number.isSafeInteger(base)) return c.json(stale, 409);
	const row = await c.env.DB.prepare(
		`UPDATE library_documents SET kind=?1,title=?2,body=?3,rev=rev+1,restored_from=?4,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?5 AND owner=?6 AND rev=?7 RETURNING id,rev`,
	)
		.bind(
			item.kind,
			item.title,
			item.body,
			restore,
			id(c),
			uid(c),
			Number(base),
		)
		.first();
	if (!row) return (await own(c)) ? c.json(stale, 409) : c.json(missing, 404);
	if (restore) await log(c, "library.restore", { version: restore });
	return c.json(row);
}
library.put("/:id", requireJsonBody, async (c) => {
	const data = await payload(c);
	const item = fields(data);
	return item ? save(c, item, data.base) : c.json(bad, 400);
});
library.delete("/:id", requireJsonBody, async (c) => {
	const { base } = await payload(c);
	if (!Number.isSafeInteger(base)) return c.json(stale, 409);
	const result = await c.env.DB.prepare(
		"DELETE FROM library_documents WHERE id=?1 AND owner=?2 AND rev=?3",
	)
		.bind(id(c), uid(c), Number(base))
		.run();
	if (!result.meta?.changes)
		return (await own(c)) ? c.json(stale, 409) : c.json(missing, 404);
	await log(c, "library.delete");
	return c.json({ ok: true });
});
library.post("/:id/share", requireJsonBody, async (c) => {
	if (!(await own(c))) return c.json(missing, 404);
	const { account } = await payload(c);
	if (typeof account !== "string" || !account.trim())
		return c.json({ error: "account", message: "输入对方的登录名" }, 400);
	const row = await c.env.DB.prepare(`INSERT INTO library_access(doc_id,uid)
   SELECT ?1,uid FROM users WHERE account=?2 AND uid<>?3 AND status='active'
   ON CONFLICT DO NOTHING RETURNING uid`)
		.bind(id(c), account.trim(), uid(c))
		.first<{ uid: number }>();
	if (!row)
		return c.json(
			{ error: "account", message: "无法共享，请核对账号或已有授权" },
			409,
		);
	await log(c, "library.share", { uid: row.uid });
	return c.json({ ok: true });
});
library.delete("/:id/share/:uid", async (c) => {
	const reader = Number(c.req.param("uid"));
	if (!Number.isSafeInteger(reader) || !(await own(c)))
		return c.json(missing, 404);
	await c.env.DB.prepare(
		"DELETE FROM library_access WHERE doc_id=?1 AND uid=?2",
	)
		.bind(id(c), reader)
		.run();
	await log(c, "library.revoke", { uid: reader });
	return c.json({ ok: true });
});
library.post("/:id/files", requireJsonBody, async (c) => {
	if (!(await own(c))) return c.json(missing, 404);
	const { name, data } = await payload(c);
	if (
		typeof name !== "string" ||
		typeof data !== "string" ||
		!name.trim() ||
		name.length > 160 ||
		data.length > 1398104
	)
		return c.json({ error: "file", message: "附件上限 1 MiB" }, 413);
	const bytes = decodeBase64(data);
	if (!bytes || bytes.length > 1048576)
		return c.json({ error: "file", message: "文件无效或过大" }, 400);
	const type = sniffImageMime(bytes);
	const mime =
		type &&
		[
			"image/jpeg",
			"image/webp",
			"image/png",
			"image/gif",
			"image/avif",
		].includes(type)
			? type
			: "application/octet-stream";
	const row =
		await c.env.DB.prepare(`INSERT INTO library_files(doc_id,name,mime,bytes,data)
   SELECT ?1,?2,?3,?4,?5 WHERE (SELECT count(*) FROM library_files WHERE doc_id=?1)<20 RETURNING id`)
			.bind(
				id(c),
				name.trim().replace(/[\p{Cc}\\/]/gu, "_"),
				mime,
				bytes.length,
				data,
			)
			.first<{ id: number }>();
	if (!row)
		return c.json({ error: "limit", message: "每份文档最多 20 个附件" }, 409);
	await log(c, "library.file", { id: row.id, method: "add" });
	return c.json(row, 201);
});
library.get("/:id/files/:fid", async (c) => {
	const fid = Number(c.req.param("fid"));
	if (!Number.isSafeInteger(fid)) return c.json(missing, 404);
	const file =
		await c.env.DB.prepare(`SELECT f.data,f.mime,f.name FROM library_files f JOIN library_documents d ON d.id=f.doc_id
   JOIN users u ON u.uid=d.owner AND u.status='active' WHERE ${canRead} AND d.id=?2 AND f.id=?3`)
			.bind(uid(c), id(c), fid)
			.first<{ data: string; mime: string; name: string }>();
	if (!file) return c.json(missing, 404);
	const bytes = decodeBase64(file.data);
	if (!bytes) return c.json(missing, 404);
	const mode =
		file.mime.startsWith("image/") && c.req.query("download") !== "1"
			? "inline"
			: "attachment";
	return new Response(bytes.slice().buffer, {
		headers: {
			"Content-Type": file.mime,
			"Content-Disposition": `${mode}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "default-src 'none'; sandbox",
			"Cross-Origin-Resource-Policy": "same-origin",
			"Cache-Control": "private, no-store",
			Vary: "Cookie",
		},
	});
});
library.delete("/:id/files/:fid", async (c) => {
	const fid = Number(c.req.param("fid"));
	if (!Number.isSafeInteger(fid) || !(await own(c)))
		return c.json(missing, 404);
	await c.env.DB.prepare("DELETE FROM library_files WHERE doc_id=?1 AND id=?2")
		.bind(id(c), fid)
		.run();
	await log(c, "library.file", { id: fid, method: "remove" });
	return c.json({ ok: true });
});
library.get("/:id/versions", async (c) => {
	if (!(await own(c))) return c.json(missing, 404);
	const { version, page } = c.req.query();
	if (version !== undefined) {
		if (!/^\d+$/.test(version)) return c.json(missing, 404);
		const v = await c.env.DB.prepare(
			"SELECT title,kind,body FROM library_versions WHERE doc_id=?1 AND rev=?2",
		)
			.bind(id(c), Number(version))
			.first<{ title: string; kind: string; body: string }>();
		return v
			? c.json({
					text: `${v.kind === "note" ? "笔记" : "私密文章"} · ${v.title}\n\n${v.body}`,
				})
			: c.json(missing, 404);
	}
	const offset =
		Number.isSafeInteger(Number(page)) && Number(page) > 0
			? (Number(page) - 1) * 20
			: 0;
	const rows =
		(
			await c.env.DB.prepare(
				"SELECT CAST(v.rev AS TEXT) rev,v.saved_at,v.restored_from,v.title,'本人' author FROM library_versions v WHERE v.doc_id=?1 ORDER BY v.rev DESC LIMIT 21 OFFSET ?2",
			)
				.bind(id(c), offset)
				.all()
		).results ?? [];
	return c.json({ items: rows.slice(0, 20), more: rows.length > 20 });
});
library.post("/:id/versions/restore", requireJsonBody, async (c) => {
	if (!(await own(c))) return c.json(missing, 404);
	const { base, version } = await payload(c);
	if (!/^\d+$/.test(String(version))) return c.json(missing, 404);
	const v = await c.env.DB.prepare(
		"SELECT kind,title,body FROM library_versions WHERE doc_id=?1 AND rev=?2",
	)
		.bind(id(c), Number(version))
		.first<NonNullable<ReturnType<typeof fields>>>();
	return v ? save(c, v, base, Number(version)) : c.json(missing, 404);
});
