import { type Context, Hono } from "hono";
import { writeAudit } from "../lib/audit";
import {
	collectionFile,
	readCollection,
	serializeCollection,
} from "../lib/collections";
import { pendingCount } from "../lib/comments";
import { readDeployment } from "../lib/deployment";
import {
	BLOG,
	commitText,
	listRepoTree,
	readRepoFile,
} from "../lib/github-contents";
import { reviewAccess, reviewWhere } from "../lib/review-access";
import { readSecret } from "../lib/site-config";
import { requireRole } from "../middleware/auth";
import { requireJsonBody, sameOriginGuard } from "../middleware/guard";
import type { AppEnv } from "../types";
import { githubOAuthConfig } from "./auth";

export const editorial: Hono<AppEnv> = new Hono<AppEnv>();
const missing = {
	error: "github_token_missing",
	message: "请先在站点设置中配置仓库令牌",
};
const stale = {
	error: "stale",
	message: "文件已变化，请复制本地改动后重新打开",
};
function tokenFor(c: Context<AppEnv>) {
	return readSecret(c.env.DB, c.env.PASSWORD_ENC_KEY ?? "", "github_token");
}

editorial.get("/pending-counts", reviewAccess, async (c) => {
	const user = c.get("user");
	if (!user) return c.json({ error: "unauthorized" }, 401);
	const [comments, review] = await Promise.all([
		user.role === "user" ? 0 : pendingCount(c.env.DB),
		c.env.DB.prepare(
			`SELECT COUNT(*) AS n FROM posts p WHERE p.status='pending' AND ${reviewWhere(user)}`,
		)
			.bind(user.uid)
			.first<number>("n"),
	]);
	return c.json({ comments, review: review ?? 0 });
});

editorial.get("/collections/:kind", requireRole("admin"), async (c) => {
	const kind = c.req.param("kind");
	const name = c.req.query("file");
	if (!collectionFile(kind, name ?? "sample.md"))
		return c.json({ error: "invalid_file", message: "文件名无效" }, 400);
	const token = await tokenFor(c);
	if (!token) return c.json(missing, 412);
	if (name) {
		const result = await readRepoFile({
			...BLOG,
			token,
			path: `src/content/${kind}/${name}`,
		});
		if (!result.ok)
			return c.json({ error: "read_failed", message: result.message }, 502);
		if (!result.content || !result.sha)
			return c.json({ error: "missing", message: "文件不存在" }, 404);
		try {
			return c.json({ ...readCollection(result.content), sha: result.sha });
		} catch {
			return c.json(
				{ error: "invalid_header", message: "文件头无法解析，请检查源文件" },
				422,
			);
		}
	}
	const tree = await listRepoTree({ ...BLOG, token });
	if (!tree.ok)
		return c.json({ error: "read_failed", message: tree.message }, 502);
	const base = `src/content/${kind}/`;
	const files = tree.entries
		.filter((item) => item.path.startsWith(base))
		.map((item) => item.path.slice(base.length))
		.filter((name) => collectionFile(kind, name))
		.sort();
	return c.json({
		files: kind === "dynamic" ? files.reverse() : files,
		truncated: tree.truncated,
	});
});

editorial.on(
	["PUT", "DELETE"],
	"/collections/:kind",
	requireRole("admin"),
	sameOriginGuard,
	requireJsonBody,
	async (c) => {
		const kind = c.req.param("kind");
		const payload = await c.req.json().catch(() => null);
		const name = typeof payload?.file === "string" ? payload.file : "";
		const path = collectionFile(kind, name);
		const remove = c.req.method === "DELETE";
		if (
			!path ||
			(payload.sha !== null &&
				(typeof payload.sha !== "string" ||
					!/^[0-9a-f]{40}$/.test(payload.sha))) ||
			(remove && !payload.sha)
		)
			return c.json(
				{ error: "invalid_file", message: "请检查文件名和版本号" },
				400,
			);
		const token = await tokenFor(c);
		if (!token) return c.json(missing, 412);
		const previous = await readRepoFile({ ...BLOG, token, path });
		if (!previous.ok)
			return c.json({ error: "read_failed", message: previous.message }, 502);
		if (previous.sha !== payload.sha) return c.json(stale, 409);
		let content: string | null = null;
		if (!remove) {
			try {
				content = serializeCollection(
					kind,
					previous.content,
					payload.data,
					payload.body,
				);
			} catch (error) {
				return c.json(
					{
						error: "invalid_content",
						message: error instanceof Error ? error.message : "内容格式无效",
					},
					400,
				);
			}
			if (content === previous.content)
				return c.json({ sha: previous.sha, unchanged: true });
		}
		const result = await commitText({
			token,
			path,
			content,
			sha: payload.sha,
			message: `content(${kind}): ${remove ? "remove" : "save"} ${name}`,
		});
		if (!result.ok)
			return c.json(
				{ error: "write_failed", message: result.message },
				result.status,
			);
		await writeAudit(c.env.DB, {
			action: remove ? "collection.delete" : "collection.save",
			actorUid: c.get("user")?.uid,
			target: path,
			detail: { sha: result.commit },
		});
		return c.json(result);
	},
);

editorial.get("/deployment", requireRole("admin"), async (c) => {
	const [token, config] = await Promise.all([
		tokenFor(c),
		githubOAuthConfig(c),
	]);
	const deployment = await readDeployment(c.env.ASSETS, c.req.url, token);
	return c.json({
		...deployment,
		oauthReady: Boolean(
			config.clientId && config.clientSecret && c.env.AUTH_PEPPER,
		),
	});
});
