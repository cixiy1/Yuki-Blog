import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import type { SessionUser } from "./users";

export async function managesReviewGroup(
	db: D1Database,
	uid: number,
): Promise<boolean> {
	return !!(await db
		.prepare(`SELECT 1 FROM org_members m JOIN orgs o ON o.id=m.org_id
   WHERE o.status='active' AND o.can_review=1 AND m.uid=?1 AND m.role IN ('owner','admin') LIMIT 1`)
		.bind(uid)
		.first());
}

// The same predicate scopes counts, queue, single-post reads, comments and decisions.
// Parameter 1 is the reviewer. A pending submission is tied to its current author and group.
export function reviewWhere(user: SessionUser): string {
	if (user.role === "admin") return "?1>0";
	const independent = `p.uid<>?1 AND NOT EXISTS (SELECT 1 FROM post_collaborators c WHERE c.post_id=p.id AND c.uid=?1 AND c.status='active')`;
	if (user.role === "reviewer")
		return `${independent} AND p.status IN ('pending','published','rejected')`;
	return `${independent} AND p.status='pending' AND EXISTS(
   SELECT 1 FROM orgs o JOIN org_members mgr ON mgr.org_id=o.id
   JOIN org_members author ON author.org_id=o.id AND author.uid=p.uid
   WHERE o.id=p.org_id AND o.can_review=1 AND o.status='active' AND mgr.uid=?1 AND mgr.role IN ('owner','admin')
 )`;
}

export const reviewAccess: MiddlewareHandler<AppEnv> = async (c, next) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized", message: "请先登录" }, 401);
	const forbidden = () =>
		c.json({ error: "forbidden", message: "没有此稿件的审核权限" }, 403);
	if (user.status !== "active") return forbidden();
	const id = c.req.param("id");
	if (id) {
		if (!Number.isSafeInteger(Number(id))) return forbidden();
		const allowed = await c.env.DB.prepare(
			`SELECT p.id FROM posts p WHERE p.id=?2 AND ${reviewWhere(user)}`,
		)
			.bind(user.uid, Number(id))
			.first();
		if (!allowed) return forbidden();
	} else if (
		user.role === "user" &&
		!(await managesReviewGroup(c.env.DB, user.uid))
	)
		return forbidden();
	await next();
};
