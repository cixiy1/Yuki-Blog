/**
 * 每篇文章的阅读量（管理端列表用）。
 *
 * 2026-12-01 起数据在 D1（迁移 0016_stats.sql 的 stats_post_view 表），
 * 一次 `IN` 查询就能拿到整页的阅读量。
 *
 * 早先走 abacus：它只有 `/get/<ns>/<key>` 单键接口，30 篇要发 30 个外部请求，
 * 还容易被限流。既然计数已经搬进 D1，这里就没有再绕出去的理由。
 *
 * ⚠️ `statsId()` 的算法必须和 `src/utils/stats-utils.ts` 一致，
 *    差一个字符读到的就是另一篇文章（表现为管理端显示 0、前台有数字）。
 */

/** 与 src/utils/stats-utils.ts：FNV-1a 32 位后转 36 进制，前缀 p 保证长度 ≥ 3 */
export function statsId(slug: string): string {
	const source = String(slug || "").replace(/\.(md|mdx|markdown)$/i, "");
	let hash = 0x811c9dc5;
	for (let i = 0; i < source.length; i++) {
		hash ^= source.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `p${hash.toString(36)}`;
}

export interface PostViewsResult {
	/** slug → 阅读量；没统计到的 slug 不在表里 */
	views: Record<string, number>;
	error?: string;
}

/**
 * 批量读阅读量。slug 先哈希成统计 id，再一次查完。
 */
export async function readPostViews(
	db: D1Database,
	slugs: string[],
): Promise<PostViewsResult> {
	const uniq = [...new Set(slugs.map((s) => String(s || "").trim()))].filter(
		Boolean,
	);
	if (uniq.length === 0) return { views: {} };

	const byId = new Map<string, string>();
	for (const slug of uniq) byId.set(statsId(slug), slug);
	const ids = [...byId.keys()];

	try {
		const rows = await db
			.prepare(
				`SELECT post_id, value FROM stats_post_view
				  WHERE post_id IN (${ids.map((_, i) => `?${i + 1}`).join(",")})`,
			)
			.bind(...ids)
			.all<{ post_id: string; value: number }>();

		const views: Record<string, number> = {};
		for (const row of rows.results ?? []) {
			const slug = byId.get(row.post_id);
			if (slug) views[slug] = Number(row.value) || 0;
		}
		// 表里没有 = 这篇文章还没被读过。补 0 让前端不用区分「没数据」和「零阅读」
		for (const slug of uniq) {
			if (!(slug in views)) views[slug] = 0;
		}
		return { views };
	} catch (error) {
		// 一个装饰性指标，读失败不该让整个列表报错
		console.error("[post-views] query failed", error);
		return { views: {}, error: "stats_unreachable" };
	}
}
