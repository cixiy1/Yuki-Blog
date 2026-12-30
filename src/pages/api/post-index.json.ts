import { profileConfig } from "@/config/profileConfig";
import { getSortedPosts } from "@/utils/content-utils";
import { coverThumb } from "@/utils/cover-thumb";

/**
 * 仓库里已有文章的元数据索引，给管理端「我的文章」用。
 *
 * 这些文章是在用户系统之前写的，从来没进过 D1（草稿 → 审核 → 发布那条链）。
 * Worker 读不到 git，所以构建期把 frontmatter 压成一份静态 JSON，
 * 由 `/api/me/posts` 读出来合并进列表，否则管理端只能看到自己新建的草稿。
 */
export async function GET(): Promise<Response> {
	const posts = await getSortedPosts();

	const data = await Promise.all(
		posts
			.filter((post) => !post.data.draft && post.data.visibility === "public")
			.map(async (post) => ({
				slug: post.id,
				locked: !!post.data.password,
				title: post.data.title,
				description: post.data.description,
				published: post.data.published.getTime(),
				updated: post.data.updated?.getTime() ?? null,
				tags: post.data.tags,
				category: post.data.category ?? "",
				series: post.data.series,
				// 编辑页选系列时要看同系列里哪些序号已被占用
				seriesOrder: post.data.seriesOrder ?? null,
				cover: await coverThumb(post.data.image, post.filePath ?? ""),
				sourceLink: post.data.sourceLink,
				author: post.data.author,
				byline: post.data.author.trim() || profileConfig.name,
				repoPath: post.filePath ?? "",
			})),
	);

	return new Response(JSON.stringify(data), {
		headers: { "content-type": "application/json; charset=utf-8" },
	});
}
