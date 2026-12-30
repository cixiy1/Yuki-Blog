import { canReadPost, readProtectedPosts } from "./protected-posts";
import type { SessionUser } from "./users";

/**
 * 仓库里已有文章的索引。
 *
 * 构建期由 `src/pages/api/post-index.json.ts` 产出，随静态资源发布。
 * Worker 读不到 git，只能读这份快照——所以它反映的是「上次构建时」的仓库状态，
 * 管理端改完文章走 P4 的发布链路，构建完成后刷新即可看到最新。
 */

export interface RepoPost {
	slug: string;
	title: string;
	description: string;
	published: number;
	updated: number | null;
	tags: string[];
	category: string;
	series: string;
	/** 同系列内的排序号；老文章可能没写 */
	seriesOrder: number | null;
	cover: string;
	sourceLink: string;
	author: string;
	byline?: string;
	repoPath: string;
	/** 只有受限文章的快照带这个字段；公开那份里一律是 undefined，按 public 处理 */
	visibility?: string;
	locked?: boolean;
}

/** Use this deployment's snapshots only. An old allow-list may outlive a withdrawal. */
async function readSnapshot(
	assets: AssetsFetcher,
	file: string,
): Promise<RepoPost[]> {
	try {
		const res = await assets.fetch(
			new URL(`https://assets.local/api/${file}.json`),
		);
		if (!res.ok) return [];
		const result = await res.json();
		return Array.isArray(result) ? result : [];
	} catch {
		return [];
	}
}
export async function readRepoPosts(
	assets: AssetsFetcher,
): Promise<RepoPost[]> {
	return (await readSnapshot(assets, "post-index")).filter(
		(p) =>
			p &&
			typeof p.slug === "string" &&
			(p.visibility ?? "public") === "public",
	);
}

/**
 * 管理端看到的那份仓库文章清单 = 公开全部 + 这个人有权读的受限文章。
 *
 * 不合并的话，受限文章在「我的文章」里直接消失：作者既点不进去也改不了，
 * 只能去仓库手改 frontmatter。判定用的规则跟文章页完全一致（canReadPost），
 * 避免出现「列表里看得到、点进去 404」。
 */
export async function readRepoPostsFor(
	assets: AssetsFetcher,
	user: SessionUser | null,
	db?: D1Database,
): Promise<RepoPost[]> {
	const [published, guards] = await Promise.all([
		readRepoPosts(assets),
		readProtectedPosts(assets),
	]);
	if (!guards) return [];
	const base = published.filter((p) => !guards.has(p.slug));
	if (user?.status !== "active" || !guards.size) return base;
	const extra = await readSnapshot(assets, "protected-post-meta");
	if (!extra.length) return base;

	const orgs = new Set<string>();
	if (db && extra.some((p) => guards.get(p.slug)?.orgs?.length)) {
		const mine = await db
			.prepare(
				"SELECT o.slug FROM orgs o JOIN org_members m ON m.org_id=o.id WHERE m.uid=?1 AND o.status='active'",
			)
			.bind(user.uid)
			.all<{ slug: string }>();
		for (const { slug } of mine.results ?? []) orgs.add(slug);
	}
	const readable = extra.filter((post) => {
		const guard = guards.get(post.slug);
		return guard
			? canReadPost(user, guard) || guard.orgs?.some((slug) => orgs.has(slug))
			: false;
	});
	return readable.length > 0 ? [...base, ...readable] : base;
}
