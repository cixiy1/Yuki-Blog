import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import {
	joinMarkdown,
	readAll,
	setField,
	splitMarkdown,
} from "../lib/frontmatter";
import { BLOG, commitText, gh } from "../lib/github-contents";
import { readRepoFile } from "../lib/repo-posts";
import { readSecret } from "../lib/site-config";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";
import { resolveRepoPath } from "./me";

export const versions: Hono<AppEnv> = new Hono<AppEnv>();
const limit = 20;
const denied = { error: "not_found", message: "文章或版本不存在" };
const stale = {
	error: "stale",
	message: "文章已被修改，请先重新载入并核对版本",
};
const protectedKeys = [
	"visibility",
	"visibleTo",
	"draft",
	"password",
	"passwordHint",
	"slug",
	"org",
	"published",
];
type Snapshot = {
	title: string;
	summary: string | null;
	cover: string | null;
	slug: string;
	tags: string | null;
	body: string;
	meta_json: string | null;
	rev: number;
};
type Commit = {
	sha: string;
	commit: { message: string; author: { name: string; date: string } };
	author?: { login?: string };
};
function draftText(item: Snapshot): string {
	const fields = {
		...JSON.parse(item.meta_json || "{}"),
		title: item.title,
		description: item.summary,
		tags: JSON.parse(item.tags || "[]"),
		slug: item.slug,
		cover: item.cover,
	};
	delete fields.password;
	return `${JSON.stringify(fields, null, 2)}\n\n${item.body ?? ""}`;
}
function repoText(raw: string): string {
	const { frontmatter, body } = splitMarkdown(raw);
	return joinMarkdown(setField(frontmatter, "password", null), body);
}
function historyRow(item: Commit) {
	const match = /\(uid (\d+)\)\s*$/.exec(item.commit.message);
	return {
		rev: item.sha,
		author: match
			? `站内用户 ${match[1]}`
			: item.author?.login || item.commit.author.name,
		saved_at: item.commit.author.date,
		title: item.commit.message.split("\n")[0].slice(0, 140),
	};
}

versions.get("/", requireAuth, async (c) => {
	const user = c.get("user");
	if (!user) return c.json(denied, 404);
	const { slug, post, version, page = "1" } = c.req.query();
	const n = Number(page);
	if (!Number.isSafeInteger(n) || n < 1 || n > 1000000)
		return c.json({ error: "bad_page" }, 400);
	if (slug) {
		if (user.role !== "admin") return c.json(denied, 404);
		const path = await resolveRepoPath(c, slug);
		if (!path) return c.json(denied, 404);
		const token = await readSecret(
			c.env.DB,
			c.env.PASSWORD_ENC_KEY ?? "",
			"github_token",
		);
		if (!token)
			return c.json({ error: "token", message: "请先配置仓库令牌" }, 412);
		if (version !== undefined) {
			if (!/^[0-9a-f]{40}$/.test(version)) return c.json(denied, 404);
			const file = await readRepoFile(path, token, version);
			if (!file.ok || file.content === undefined) return c.json(denied, 404);
			return c.json({ text: repoText(file.content) });
		}
		const log = await gh<Commit[]>(
			BLOG.repo,
			`/commits?sha=${BLOG.branch}&path=${encodeURIComponent(path)}&per_page=${limit}&page=${n}`,
			token,
		);
		if (!log.ok || !Array.isArray(log.data))
			return c.json({ error: "unavailable", message: "无法获取仓库历史" }, 502);
		return c.json({
			items: log.data.map(historyRow),
			more: log.data.length === limit,
		});
	}
	const id = Number(post);
	if (
		!Number.isSafeInteger(id) ||
		!(await c.env.DB.prepare(
			"SELECT id FROM posts WHERE id=?1 AND (uid=?2 OR ?3='admin')",
		)
			.bind(id, user.uid, user.role)
			.first())
	)
		return c.json(denied, 404);
	if (version !== undefined) {
		if (!/^\d+$/.test(version)) return c.json(denied, 404);
		const item = await c.env.DB.prepare(
			"SELECT * FROM post_versions WHERE post_id=?1 AND rev=?2",
		)
			.bind(id, Number(version))
			.first<Snapshot>();
		return item ? c.json({ text: draftText(item) }) : c.json(denied, 404);
	}
	const list =
		await c.env.DB.prepare(`SELECT CAST(v.rev AS TEXT) rev,v.title,v.saved_at,v.restored_from,v.editor_uid,
    coalesce(u.display_name,u.account,CASE WHEN v.editor_uid IS NULL THEN '迁移时快照' ELSE '已注销用户' END) author
  FROM post_versions v LEFT JOIN users u ON u.uid=v.editor_uid WHERE v.post_id=?1 ORDER BY v.rev DESC LIMIT ?2 OFFSET ?3`)
			.bind(id, limit + 1, (n - 1) * limit)
			.all();
	const items = list.results ?? [];
	return c.json({ items: items.slice(0, limit), more: items.length > limit });
});

versions.post(
	"/restore",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user) return c.json(denied, 404);
		const { slug, post, version, base } =
			(await c.req.json().catch(() => ({}))) ?? {};
		if (typeof slug === "string" && slug) {
			if (
				user.role !== "admin" ||
				typeof version !== "string" ||
				!/^[0-9a-f]{40}$/.test(version)
			)
				return c.json(denied, 404);
			const path = await resolveRepoPath(c, slug);
			if (!path) return c.json(denied, 404);
			const token = await readSecret(
				c.env.DB,
				c.env.PASSWORD_ENC_KEY ?? "",
				"github_token",
			);
			if (!token)
				return c.json({ error: "token", message: "请先配置仓库令牌" }, 412);
			const [now, previous] = await Promise.all([
				readRepoFile(path, token),
				readRepoFile(path, token, version),
			]);
			if (!previous.ok || !now.ok || !previous.content || !now.content)
				return c.json(denied, 404);
			if (!now.sha || now.sha !== base) return c.json(stale, 409);
			const present = readAll(splitMarkdown(now.content).frontmatter);
			const old = splitMarkdown(previous.content);
			let fm = old.frontmatter;
			for (const key of protectedKeys)
				fm = setField(fm, key, present[key] ?? null);
			const content = joinMarkdown(fm, old.body);
			if (!readAll(fm).title)
				return c.json(
					{ error: "bad_version", message: "此版本缺少有效标题" },
					400,
				);
			const result = await commitText({
				token,
				path,
				sha: now.sha,
				content,
				message: `revert(post): 恢复 ${version.slice(0, 10)} (uid ${user.uid})`,
			});
			if (!result.ok)
				return c.json(
					result.status === 409
						? stale
						: { error: "repo", message: result.message },
					result.status,
				);
			await writeAudit(c.env.DB, {
				actorUid: user.uid,
				action: "post.version.restore",
				target: `post:${slug}`,
				detail: { version, commit: result.commit },
			});
			return c.json({ ok: true, sha: result.sha, commit: result.commit });
		}
		if (
			!Number.isSafeInteger(post) ||
			!Number.isSafeInteger(base) ||
			!/^\d+$/.test(String(version)) ||
			!Number.isSafeInteger(Number(version))
		)
			return c.json(denied, 404);
		const db = c.env.DB;
		const live = await db
			.prepare(
				"SELECT meta_json FROM posts WHERE id=?1 AND (uid=?2 OR ?3='admin') AND status IN ('draft','rejected')",
			)
			.bind(post, user.uid, user.role)
			.first<{ meta_json: string | null }>();
		if (!live) return c.json(denied, 404);
		const item = await db
			.prepare("SELECT * FROM post_versions WHERE post_id=?1 AND rev=?2")
			.bind(post, Number(version))
			.first<Snapshot>();
		if (!item) return c.json(denied, 404);
		const meta = JSON.parse(item.meta_json || "{}");
		const present = JSON.parse(live.meta_json || "{}");
		for (const key of protectedKeys) {
			delete meta[key];
			if (present[key] !== undefined) meta[key] = present[key];
		}
		const row = await db
			.prepare(`UPDATE posts SET title=?1,summary=?2,cover=?3,tags=?4,meta_json=?5,body=?6,
   rev=rev+1,editor_uid=?7,restored_from=?8,updated_at=datetime('now')
   WHERE id=?9 AND rev=?10 AND status IN ('draft','rejected') AND (uid=?7 OR ?11='admin') RETURNING rev`)
			.bind(
				item.title,
				item.summary,
				item.cover,
				item.tags,
				JSON.stringify(meta),
				item.body,
				user.uid,
				item.rev,
				post,
				base,
				user.role,
			)
			.first<{ rev: number }>();
		if (!row) return c.json(stale, 409);
		await writeAudit(db, {
			actorUid: user.uid,
			action: "post.version.restore",
			target: `post:${post}`,
			detail: { version: item.rev, to: row.rev },
		});
		return c.json({ ok: true, rev: row.rev });
	},
);
