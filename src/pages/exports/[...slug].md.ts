import type { CollectionEntry } from "astro:content";
import type { APIContext } from "astro";
import { articleMarkdown } from "@/lib/article-export";
import { publicContent } from "@/lib/public-content";
import { getCitation } from "@/utils/article-export";
import { getSortedPosts } from "@/utils/content-utils";

export async function getStaticPaths(): Promise<
	Array<{
		params: { slug: string };
		props: { entry: CollectionEntry<"posts"> };
	}>
> {
	const posts = await getSortedPosts();
	return posts
		.filter((p) => publicContent(p.data))
		.map((entry) => ({ params: { slug: entry.id }, props: { entry } }));
}
export function GET({ props }: APIContext): Response {
	const entry = props.entry as CollectionEntry<"posts">;
	if (!entry || !publicContent(entry.data))
		return new Response(null, { status: 404 });
	return new Response(articleMarkdown(entry, getCitation(entry)), {
		headers: {
			"content-type": "text/markdown; charset=utf-8",
			"content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(entry.id.replaceAll("/", "-"))}.md`,
		},
	});
}
