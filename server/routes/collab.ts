import { Hono } from "hono";
import { writeAudit } from "../lib/audit";
import {
	addCollaborator,
	addCollaboratorUid,
	COLLAB_LIMIT,
	canEditPost,
	canManageCollaborators,
	listCollaborators,
	removeCollaborator,
} from "../lib/collab";
import { notifyCollabInvite, notifyCollabRevoked } from "../lib/collab-notify";
import { memberRole, orgById, orgMemberUids } from "../lib/orgs";
import { publicOrigin } from "../lib/origin";
import { readRepoPosts } from "../lib/post-index";
import { requireAuth } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";

/**
 * 文章共创：邀请别人一起改这一篇。
 *
 * slug 走 query 而不用路径参数——子目录里的文章 slug 本身就带 `/`，
 * 塞进 `/:slug` 会被拆成两段。
 */
export const collab: Hono<AppEnv> = new Hono<AppEnv>();

interface PostInfoRow {
	id: number;
	uid: number;
	title: string;
	repo_path: string | null;
}

export interface PostInfo {
	postId: number;
	ownerUid: number | null;
	exists: boolean;
	title: string;
	/** 已发布到仓库：编辑它会直接提交文件、触发构建 */
	published: boolean;
	/** 管理端编辑页地址；没有 id 的仓库文章走 slug 路由 */
	link: string;
}

/**
 * 这篇文章是谁的、叫什么、在管理端哪个地址。
 *
 * D1 里有行就以那一行为准；仓库里的老文章没有作者这一栏（视为站主所有，ownerUid 为 null），
 * 标题从构建快照里取。
 */
async function postInfo(
	db: D1Database,
	assets: AssetsFetcher,
	origin: string,
	slug: string,
): Promise<PostInfo> {
	if (!slug) {
		return {
			ownerUid: null,
			postId: 0,
			exists: false,
			title: "",
			published: false,
			link: origin,
		};
	}

	const row = await db
		.prepare(
			"SELECT id, uid, title, repo_path FROM posts WHERE slug = ?1 LIMIT 1",
		)
		.bind(slug)
		.first<PostInfoRow>();

	// 已经落到仓库的 D1 行改的是文件，不是草稿
	if (row) {
		const published =
			Boolean(row.repo_path) &&
			row.repo_path?.startsWith("src/content/posts/") === true;
		return {
			ownerUid: published ? null : row.uid,
			postId: published ? 0 : row.id,
			exists: true,
			title: row.title ?? "",
			published,
			link: published
				? `${origin}/admin/#/posts/repo/${encodeURIComponent(slug)}`
				: `${origin}/admin/#/posts/${row.id}`,
		};
	}

	const posts = await readRepoPosts(assets);
	const hit = posts.find((post) => post.slug === slug);
	return {
		ownerUid: null,
		postId: 0,
		exists: Boolean(hit),
		title: hit?.title ?? "",
		published: true,
		link: `${origin}/admin/#/posts/repo/${encodeURIComponent(slug)}`,
	};
}

const BAD_SLUG = {
	error: "bad_request",
	message: "缺少 slug",
} as const;

const FORBIDDEN = {
	error: "forbidden",
	message: "只有作者与管理员能管理这篇的协作者",
} as const;

/** 成员名单：协作者也看得到（知道自己在和谁一起写），但只有作者能改 */
collab.get("/", requireAuth, async (c) => {
	const slug = (c.req.query("slug") ?? "").trim();
	if (!slug) return c.json(BAD_SLUG, 400);
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized", message: "请先登录" }, 401);

	const info = await postInfo(
		c.env.DB,
		c.env.ASSETS,
		publicOrigin(c.req.raw, c.env.SITE_ORIGIN),
		slug,
	);
	if (!info.exists)
		return c.json({ error: "not_found", message: "文章不存在" }, 404);

	const post = { slug, ownerUid: info.ownerUid, postId: info.postId };
	if (!(await canEditPost(c.env.DB, user, post))) {
		return c.json({ error: "forbidden", message: "这篇没有共享给你" }, 403);
	}

	return c.json({
		slug,
		limit: COLLAB_LIMIT,
		canManage: canManageCollaborators(user, post),
		sync: canManageCollaborators(user, post)
			? await syncGroups(c.env.DB, slug, info.postId)
			: [],
		members: await listCollaborators(c.env.DB, slug, info.postId),
	});
});

collab.post(
	"/invite",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user)
			return c.json({ error: "unauthorized", message: "请先登录" }, 401);

		const payload = (await c.req.json().catch(() => ({}))) as Record<
			string,
			unknown
		>;
		const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
		const account =
			typeof payload.account === "string" ? payload.account.trim() : "";
		if (!slug) return c.json(BAD_SLUG, 400);
		if (!account) {
			return c.json(
				{ error: "bad_request", message: "填入要邀请的登录名" },
				400,
			);
		}

		const info = await postInfo(
			c.env.DB,
			c.env.ASSETS,
			publicOrigin(c.req.raw, c.env.SITE_ORIGIN),
			slug,
		);
		if (!info.exists)
			return c.json({ error: "not_found", message: "文章不存在" }, 404);

		const post = { slug, ownerUid: info.ownerUid, postId: info.postId };
		if (!canManageCollaborators(user, post)) {
			return c.json(FORBIDDEN, 403);
		}

		const result = await addCollaborator(
			c.env.DB,
			slug,
			account,
			user.uid,
			info.postId,
		);
		if (!result.ok) {
			const map: Record<string, [number, string]> = {
				not_found: [404, "没有这个登录名"],
				self: [400, "自己已经是作者了"],
				exists: [409, "这个人已经在名单里"],
				inactive: [400, "这个账号还没激活或被停用了"],
				limit: [409, `一篇文章最多 ${COLLAB_LIMIT} 个协作者`],
			};
			const [status, message] = map[result.code ?? "not_found"];
			return c.json(
				{ error: result.code ?? "bad_request", message },
				status as 400,
			);
		}

		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "post.collab.invite",
			target: `post:${slug}`,
			detail: { slug, uid: result.uid ?? null },
		});

		// 已进名单了，信发不出去也不能把邀请吞回去：把结果带给前端，让它提示一句
		const mail = await notifyCollabInvite(c.env, {
			uid: result.uid ?? 0,
			title: info.title,
			inviter: user.display_name || user.account,
			link: `${publicOrigin(c.req.raw, c.env.SITE_ORIGIN)}/admin/#/posts`,
			published: info.published,
		});

		return c.json({
			ok: true,
			mail,
			members: await listCollaborators(c.env.DB, slug, info.postId),
		});
	},
);

collab.post(
	"/revoke",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user)
			return c.json({ error: "unauthorized", message: "请先登录" }, 401);

		const payload = (await c.req.json().catch(() => ({}))) as Record<
			string,
			unknown
		>;
		const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
		const uid = Number(payload.uid);
		if (!slug) return c.json(BAD_SLUG, 400);
		if (!Number.isInteger(uid) || uid <= 0) {
			return c.json({ error: "bad_request", message: "uid 非法" }, 400);
		}

		const info = await postInfo(
			c.env.DB,
			c.env.ASSETS,
			publicOrigin(c.req.raw, c.env.SITE_ORIGIN),
			slug,
		);
		if (!info.exists)
			return c.json({ error: "not_found", message: "文章不存在" }, 404);

		const post = { slug, ownerUid: info.ownerUid, postId: info.postId };
		if (!canManageCollaborators(user, post)) {
			return c.json(FORBIDDEN, 403);
		}

		const removed = await removeCollaborator(c.env.DB, slug, uid, info.postId);
		if (!removed) {
			return c.json({ error: "not_found", message: "名单里没有这个人" }, 404);
		}

		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "post.collab.revoke",
			target: `post:${slug}`,
			detail: { slug, uid },
		});

		// 收回也要说一声：对方下次点进去发现 404，不该靠猜
		const mail = await notifyCollabRevoked(c.env, {
			uid,
			title: info.title,
			operator: user.display_name || user.account,
			link: info.link,
		});

		return c.json({
			ok: true,
			mail,
			members: await listCollaborators(c.env.DB, slug, info.postId),
		});
	},
);

/**
 * 按组织整组邀请。
 *
 * 与一个一个加人的区别只在「一次加一批」：权限、上限、邮件都还是同一套。
 * 邀请人必须是这个组织的成员——否则作者能把自己没参与过的组整批拉进稿子，
 * 组里的人和作者都不认识对方。
 */
collab.post(
	"/invite-org",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user)
			return c.json({ error: "unauthorized", message: "请先登录" }, 401);

		const payload = (await c.req.json().catch(() => ({}))) as Record<
			string,
			unknown
		>;
		const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
		const orgId = Number(payload.orgId);
		if (!slug) return c.json(BAD_SLUG, 400);
		if (!Number.isInteger(orgId) || orgId <= 0) {
			return c.json({ error: "bad_request", message: "选一个组织" }, 400);
		}

		const info = await postInfo(
			c.env.DB,
			c.env.ASSETS,
			publicOrigin(c.req.raw, c.env.SITE_ORIGIN),
			slug,
		);
		if (!info.exists)
			return c.json({ error: "not_found", message: "文章不存在" }, 404);

		const post = { slug, ownerUid: info.ownerUid, postId: info.postId };
		if (!canManageCollaborators(user, post)) return c.json(FORBIDDEN, 403);

		const org = await orgById(c.env.DB, orgId);
		if (org?.status !== "active") {
			return c.json({ error: "not_found", message: "组织不存在" }, 404);
		}

		const myOrgRole = await memberRole(c.env.DB, org.id, user.uid);
		if (!myOrgRole && user.role !== "admin") {
			return c.json(
				{ error: "forbidden", message: "你不在这个组织里，不能把整组拉进来" },
				403,
			);
		}

		if (payload.sync === true) {
			await c.env.DB.prepare(
				"INSERT OR IGNORE INTO org_post_shares(slug,post_id,org_id,invited_by) VALUES(?1,?2,?3,?4)",
			)
				.bind(slug, info.postId, org.id, user.uid)
				.run();
		}
		const uids = await orgMemberUids(c.env.DB, org.id);
		let added = 0;
		let skipped = 0;
		let hitLimit = false;
		const mails: string[] = [];

		for (const uid of uids) {
			if (uid === info.ownerUid) {
				skipped++;
				continue;
			}
			const result = await addCollaboratorUid(
				c.env.DB,
				slug,
				uid,
				user.uid,
				info.postId,
				orgId,
			);
			if (!result.ok) {
				// 自己（作者）与已经在名单里的人不算失败，跳过就好
				if (result.code === "limit") {
					hitLimit = true;
					break;
				}
				skipped += 1;
				continue;
			}
			added += 1;

			// 一人一封：信里是同一个地址，但每个人都要知道「自己被拉进来了」
			const mail = await notifyCollabInvite(c.env, {
				uid,
				title: info.title,
				inviter: user.display_name || user.account,
				link: `${publicOrigin(c.req.raw, c.env.SITE_ORIGIN)}/admin/#/posts`,
				published: info.published,
			});
			mails.push(mail);
		}

		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "post.collab.invite",
			target: `post:${slug}`,
			detail: {
				slug,
				org_id: org.id,
				count: added,
				sync: payload.sync === true,
			},
		});

		return c.json({
			ok: true,
			added,
			skipped,
			limit: hitLimit,
			// 汇总：多少人拿到了信、多少人没邮箱、多少人没发出去
			mails: {
				sent: mails.filter((item) => item === "sent").length,
				no_email: mails.filter((item) => item === "no_email").length,
				no_mailer: mails.filter((item) => item === "no_mailer").length,
				failed: mails.filter((item) => item === "failed").length,
			},
			members: await listCollaborators(c.env.DB, slug, info.postId),
		});
	},
);

async function syncGroups(
	db: D1Database,
	slug: string,
	postId: number,
): Promise<{ id: number; name: string }[]> {
	return (
		(
			await db
				.prepare(
					"SELECT o.id,o.name FROM org_post_shares s JOIN orgs o ON o.id=s.org_id WHERE s.slug=?1 AND s.post_id=?2",
				)
				.bind(slug, postId)
				.all<{ id: number; name: string }>()
		).results ?? []
	);
}

collab.post(
	"/unsync",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user) return c.json({ error: "unauthorized" }, 401);
		const { slug, orgId } = await c.req.json().catch(() => ({}));
		if (typeof slug !== "string" || !Number.isSafeInteger(orgId))
			return c.json(BAD_SLUG, 400);
		const info = await postInfo(c.env.DB, c.env.ASSETS, "", slug);
		if (!info.exists || !canManageCollaborators(user, { slug, ...info }))
			return c.json(FORBIDDEN, 403);
		await c.env.DB.prepare(
			"DELETE FROM org_post_shares WHERE slug=?1 AND post_id=?2 AND org_id=?3",
		)
			.bind(slug, info.postId, orgId)
			.run();
		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "post.collab.unsync",
			target: `post:${slug}`,
			detail: { orgId },
		});
		return c.json({ ok: true });
	},
);

collab.get("/invites", requireAuth, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const rows =
		await c.env.DB.prepare(`SELECT c.id,c.generation,c.post_id,c.slug,c.created_at, p.title,
          coalesce(u.display_name,u.account) inviter, o.name org
   FROM post_collaborators c JOIN users u ON c.invited_by=u.uid
   LEFT JOIN posts p ON c.post_id=p.id
   LEFT JOIN orgs o ON c.org_id=o.id
   WHERE c.uid=?1 AND c.status='pending' ORDER BY c.updated_at DESC LIMIT 100`)
			.bind(user.uid)
			.all<{ post_id: number; title: string | null; slug: string }>();
	const index = (rows.results ?? []).some((p) => !p.post_id)
		? await readRepoPosts(c.env.ASSETS)
		: [];
	const titles = new Map(index.map((p) => [p.slug, p.title]));
	return c.json({
		invites: (rows.results ?? []).map((p) => ({
			...p,
			title: p.title || titles.get(p.slug) || p.slug,
		})),
	});
});
collab.post(
	"/respond",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user) return c.json({ error: "unauthorized" }, 401);
		const { id, generation, accept } = await c.req.json().catch(() => ({}));
		if (
			!Number.isSafeInteger(id) ||
			!Number.isSafeInteger(generation) ||
			typeof accept !== "boolean"
		)
			return c.json(
				{ error: "bad_request", message: "请选择一条有效邀请" },
				400,
			);
		const row =
			await c.env.DB.prepare(`UPDATE post_collaborators SET status=?4,updated_at=datetime('now') WHERE
   id=?1 AND uid=?2 AND generation=?3 AND status='pending'
   AND (org_id IS NULL OR EXISTS (SELECT 1 FROM org_members m WHERE m.uid=?2 AND m.org_id=post_collaborators.org_id))
   RETURNING slug`)
				.bind(id, user.uid, generation, accept ? "active" : "declined")
				.first<{ slug: string }>();
		if (!row)
			return c.json({ error: "stale", message: "邀请已撤销或已处理" }, 409);
		await writeAudit(c.env.DB, {
			actorUid: user.uid,
			action: "post.collab.respond",
			target: `post:${row.slug}`,
			detail: { id, accept, generation },
		});
		return c.json({ ok: true });
	},
);

// Offsets are relative to the visible text. Never store the selected content.
collab.post(
	"/presence",
	requireAuth,
	requireJsonBody,
	sameOriginGuard,
	async (c) => {
		const user = c.get("user");
		if (!user) return c.json({ error: "unauthorized" }, 401);
		const { slug, tab, start, end, leave } = await c.req
			.json()
			.catch(() => ({}));
		if (
			typeof slug !== "string" ||
			typeof tab !== "string" ||
			!/^[a-zA-Z0-9-]{8,64}$/.test(tab)
		)
			return c.json(BAD_SLUG, 400);
		const info = await postInfo(c.env.DB, c.env.ASSETS, "", slug);
		if (!info.exists || !(await canEditPost(c.env.DB, user, { slug, ...info })))
			return c.json({ error: "forbidden" }, 403);
		const db = c.env.DB;
		const now = Math.floor(Date.now() / 1000);
		const valid =
			Number.isSafeInteger(start) &&
			start >= 0 &&
			Number.isSafeInteger(end) &&
			end >= start &&
			end <= 1000000;
		if (leave === true) {
			await db
				.prepare(
					"DELETE FROM post_presence WHERE slug=?1 AND post_id=?2 AND uid=?3 AND tab=?4",
				)
				.bind(slug, info.postId, user.uid, tab)
				.run();
			return c.json({ editors: [] });
		}
		const results = await db.batch([
			db.prepare("DELETE FROM post_presence WHERE seen<=?1").bind(now - 45),
			db
				.prepare(`INSERT INTO post_presence(slug,post_id,uid,tab,cursor_start,cursor_end,seen) VALUES (?1,?2,?3,?4,?5,?6,?7)
     ON CONFLICT(slug,post_id,uid,tab) DO UPDATE SET cursor_start=?5,cursor_end=?6,seen=?7`)
				.bind(
					slug,
					info.postId,
					user.uid,
					tab,
					valid ? start : null,
					valid ? end : null,
					now,
				),
			db
				.prepare(`SELECT p.uid,coalesce(u.display_name,u.account) name,p.cursor_start start,p.cursor_end end
    FROM post_presence p JOIN users u ON p.uid=u.uid AND u.status='active'
    WHERE p.slug=?1 AND p.post_id=?2 AND p.seen>?3 AND NOT(p.uid=?4 AND p.tab=?5)
     AND (u.role='admin' OR u.uid=?6 OR EXISTS(SELECT 1 FROM post_collaborators pc WHERE pc.uid=p.uid AND pc.slug=p.slug AND pc.post_id=p.post_id AND pc.status='active'))
    ORDER BY p.seen DESC LIMIT 16`)
				.bind(slug, info.postId, now - 45, user.uid, tab, info.ownerUid),
		]);
		return c.json({ editors: results[2].results });
	},
);
